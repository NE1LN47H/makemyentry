import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  bookingItems,
  bookings,
  events,
  organizers,
  tickets,
  ticketTypes,
} from '@makemyentry/database';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { hashOpaqueToken } from '../auth/auth.constants.js';
import { DatabaseService } from '../database/database.service.js';
import { InventoryService } from '../ticket-types/inventory.service.js';
import { TicketsService } from '../tickets/tickets.service.js';
import { WaitlistNotificationService } from '../waitlist/waitlist-notification.service.js';
import {
  type AllocatedWaitlistOffer,
  WaitlistService,
} from '../waitlist/waitlist.service.js';
import type { CreateBookingDto } from './dto/create-booking.dto.js';

const RESERVATION_HOLD_MS = 15 * 60 * 1000;

function generateBookingReference(): string {
  const year = new Date().getUTCFullYear();
  const code = randomBytes(4).toString('hex').toUpperCase();
  return `MME-${year}-${code}`;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly ticketsService: TicketsService,
    private readonly waitlistService: WaitlistService,
    private readonly waitlistNotificationService: WaitlistNotificationService,
  ) {}

  async create(userId: string, dto: CreateBookingDto) {
    const [eventRow] = await this.databaseService.db
      .select({
        event: events,
        approvalStatus: organizers.approvalStatus,
      })
      .from(events)
      .innerJoin(organizers, eq(events.organizerId, organizers.id))
      .where(eq(events.id, dto.eventId))
      .limit(1);

    if (
      !eventRow ||
      eventRow.event.status !== 'published' ||
      eventRow.approvalStatus !== 'approved'
    ) {
      throw new NotFoundException('Event is not available for booking');
    }

    if (eventRow.event.endsAt <= new Date()) {
      throw new BadRequestException('Event has already ended');
    }

    if (eventRow.event.visibility === 'private') {
      const supplied = dto.accessCode?.trim();
      if (
        !supplied ||
        !eventRow.event.accessCodeHash ||
        hashOpaqueToken(supplied) !== eventRow.event.accessCodeHash
      ) {
        throw new ForbiddenException('Valid event access code required');
      }
    }

    const result = await this.databaseService.db.transaction(async (tx) => {
      const snapshots = await this.inventoryService.reserveItems(
        tx,
        dto.eventId,
        dto.items,
      );

      const subtotalInPaise = snapshots.reduce(
        (sum, item) => sum + item.totalPriceInPaise,
        0,
      );
      const totalInPaise = subtotalInPaise;
      const isFreeBooking = totalInPaise === 0;

      if (isFreeBooking) {
        await this.inventoryService.convertReservedToSold(tx, dto.items);
      }

      const [booking] = await tx
        .insert(bookings)
        .values({
          bookingReference: generateBookingReference(),
          userId,
          eventId: dto.eventId,
          status: isFreeBooking ? 'confirmed' : 'pending',
          subtotalInPaise,
          totalInPaise,
          currency: 'INR',
          expiresAt: isFreeBooking
            ? null
            : new Date(Date.now() + RESERVATION_HOLD_MS),
        })
        .returning();

      const insertedItems = await tx
        .insert(bookingItems)
        .values(
          snapshots.map((item) => ({
            bookingId: booking.id,
            ticketTypeId: item.ticketTypeId,
            quantity: item.quantity,
            unitPriceInPaise: item.unitPriceInPaise,
            totalPriceInPaise: item.totalPriceInPaise,
          })),
        )
        .returning();

      if (isFreeBooking) {
        await this.ticketsService.issueTicketsForBooking(tx, booking.id);
      }

      return {
        ...booking,
        items: insertedItems,
      };
    });

    if (result.status === 'confirmed') {
      await this.ticketsService.sendBookingConfirmationEmail(result.id);
    }

    return result;
  }

  async listForUser(userId: string) {
    return this.databaseService.db
      .select({
        id: bookings.id,
        bookingReference: bookings.bookingReference,
        eventId: bookings.eventId,
        eventTitle: events.title,
        eventStartsAt: events.startsAt,
        eventEndsAt: events.endsAt,
        eventTimezone: events.timezone,
        status: bookings.status,
        subtotalInPaise: bookings.subtotalInPaise,
        totalInPaise: bookings.totalInPaise,
        currency: bookings.currency,
        expiresAt: bookings.expiresAt,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(events, eq(bookings.eventId, events.id))
      .where(eq(bookings.userId, userId))
      .orderBy(desc(bookings.createdAt));
  }

  async getForUser(userId: string, bookingId: string) {
    const [row] = await this.databaseService.db
      .select({
        booking: bookings,
        eventTitle: events.title,
        eventStartsAt: events.startsAt,
        eventEndsAt: events.endsAt,
        eventTimezone: events.timezone,
      })
      .from(bookings)
      .innerJoin(events, eq(bookings.eventId, events.id))
      .where(and(eq(bookings.id, bookingId), eq(bookings.userId, userId)))
      .limit(1);

    if (!row) {
      throw new NotFoundException('Booking not found');
    }

    const items = await this.databaseService.db
      .select({
        id: bookingItems.id,
        ticketTypeId: bookingItems.ticketTypeId,
        ticketTypeName: ticketTypes.name,
        quantity: bookingItems.quantity,
        unitPriceInPaise: bookingItems.unitPriceInPaise,
        totalPriceInPaise: bookingItems.totalPriceInPaise,
      })
      .from(bookingItems)
      .innerJoin(ticketTypes, eq(bookingItems.ticketTypeId, ticketTypes.id))
      .where(eq(bookingItems.bookingId, row.booking.id));

    return {
      ...row.booking,
      eventTitle: row.eventTitle,
      eventStartsAt: row.eventStartsAt,
      eventEndsAt: row.eventEndsAt,
      eventTimezone: row.eventTimezone,
      items,
    };
  }

  /**
   * Cancels an attendee's booking and atomically routes released seats through
   * the waitlist allocation engine before returning unmatched seats to the
   * public pool.
   *
   * - `pending` bookings release `quantity_reserved` (and mark any linked
   *   `offered` waitlist entry `cancelled` first so the user is not re-offered).
   * - `confirmed` free bookings (`totalInPaise === 0`) release `quantity_sold`
   *   and cancel issued tickets if the event has not started and no ticket has
   *   been checked in.
   * - `confirmed` paid bookings are rejected pending an approved refund policy.
   */
  async cancelForUser(userId: string, bookingId: string) {
    const now = new Date();

    const { cancelled, allocatedOffers } =
      await this.databaseService.db.transaction(async (tx) => {
      const lockedRows = await tx.execute<{
        id: string;
        user_id: string;
        event_id: string;
        status: string;
        total_in_paise: number;
      }>(
        sql`SELECT id, user_id, event_id, status, total_in_paise FROM bookings WHERE id = ${bookingId} FOR UPDATE`,
      );
      const locked = lockedRows[0];

      if (!locked || locked.user_id !== userId) {
        throw new NotFoundException('Booking not found');
      }

      if (locked.status === 'cancelled' || locked.status === 'expired' || locked.status === 'refunded') {
        throw new ConflictException(`Booking is already ${locked.status}`);
      }

      let source: 'reserved' | 'sold';
      if (locked.status === 'pending') {
        source = 'reserved';
        await this.waitlistService.markStatusForOfferedBooking(
          tx,
          locked.id,
          'cancelled',
        );
      } else if (locked.status === 'confirmed') {
        if (Number(locked.total_in_paise) > 0) {
          throw new ConflictException(
            'Paid bookings cannot be cancelled without an approved refund policy',
          );
        }

        const [eventRow] = await tx
          .select({ startsAt: events.startsAt })
          .from(events)
          .where(eq(events.id, locked.event_id))
          .limit(1);

        if (eventRow && eventRow.startsAt <= now) {
          throw new BadRequestException(
            'Cannot cancel a booking after the event has started',
          );
        }

        const [usedTicket] = await tx
          .select({ id: tickets.id })
          .from(tickets)
          .where(
            and(eq(tickets.bookingId, locked.id), eq(tickets.status, 'used')),
          )
          .limit(1);

        if (usedTicket) {
          throw new ConflictException(
            'Cannot cancel a booking with checked-in tickets',
          );
        }

        await tx
          .update(tickets)
          .set({ status: 'cancelled' })
          .where(
            and(eq(tickets.bookingId, locked.id), eq(tickets.status, 'valid')),
          );

        source = 'sold';
      } else {
        throw new ConflictException(`Booking cannot be cancelled in status ${locked.status}`);
      }

      const [cancelled] = await tx
        .update(bookings)
        .set({ status: 'cancelled', expiresAt: null })
        .where(eq(bookings.id, locked.id))
        .returning();

      const items = await tx
        .select({
          ticketTypeId: bookingItems.ticketTypeId,
          quantity: bookingItems.quantity,
        })
        .from(bookingItems)
        .where(eq(bookingItems.bookingId, locked.id))
        .orderBy(asc(bookingItems.ticketTypeId));

      const offers: AllocatedWaitlistOffer[] = [];
      for (const item of items) {
        const allocation = await this.waitlistService.allocateFromRelease(
          tx,
          item.ticketTypeId,
          item.quantity,
          { now, source },
        );
        offers.push(...allocation.allocatedOffers);
      }

      return { cancelled, allocatedOffers: offers };
    });

    if (allocatedOffers.length > 0) {
      await this.waitlistNotificationService.dispatchOfferNotifications(
        allocatedOffers,
      );
    }

    return cancelled;
  }
}
