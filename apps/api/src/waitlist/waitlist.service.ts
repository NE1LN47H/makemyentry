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
  pushTokens,
  ticketTypes,
  waitlistEntries,
} from '@makemyentry/database';
import { and, asc, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { hashOpaqueToken } from '../auth/auth.constants.js';
import { DatabaseService } from '../database/database.service.js';
import type { DbTransaction } from '../ticket-types/inventory.service.js';
import type { JoinWaitlistDto } from './dto/join-waitlist.dto.js';

export const WAITLIST_OFFER_TTL_MS = 10 * 60 * 1000;

export function generateWaitlistBookingReference(): string {
  const year = new Date().getUTCFullYear();
  const code = randomBytes(4).toString('hex').toUpperCase();
  return `MME-${year}-${code}`;
}

export interface AllocatedWaitlistOffer {
  waitlistEntryId: string;
  userId: string;
  eventId: string;
  eventTitle: string;
  eventStartsAt: Date;
  eventTimezone: string;
  ticketTypeId: string;
  ticketTypeName: string;
  quantity: number;
  priceInPaise: number;
  bookingId: string;
  bookingReference: string;
  offerExpiresAt: Date;
}

export interface AllocateFromReleaseOptions {
  now?: Date;
  source?: 'reserved' | 'sold';
}

export interface AllocateFromReleaseResult {
  allocatedOffers: AllocatedWaitlistOffer[];
  returnedToPublic: number;
}

export type WaitlistStatus =
  | 'waiting'
  | 'offered'
  | 'claimed'
  | 'expired'
  | 'cancelled';

export interface WaitlistEntryEventSummary {
  id: string;
  title: string;
  slug: string;
  coverImageUrl: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  status: string;
}

export interface WaitlistEntryTicketTypeSummary {
  id: string;
  name: string;
  priceInPaise: number;
  status: string;
}

export interface WaitlistEntryResponse {
  id: string;
  event: WaitlistEntryEventSummary;
  ticketType: WaitlistEntryTicketTypeSummary;
  quantity: number;
  status: WaitlistStatus;
  queuePosition: number | null;
  offerExpiresAt: string | null;
  offeredBookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaitlistLeaveResponse {
  id: string;
  eventId: string;
  ticketTypeId: string;
  quantity: number;
  status: WaitlistStatus;
  queuePosition: null;
  offerExpiresAt: string | null;
  offeredBookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface WaitlistListRow extends Record<string, unknown> {
  id: string;
  quantity: number;
  status: WaitlistStatus;
  queue_position: number | null;
  offer_expires_at: Date | string | null;
  offered_booking_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  event_id: string;
  event_title: string;
  event_slug: string;
  event_cover_image_url: string | null;
  event_starts_at: Date | string;
  event_ends_at: Date | string;
  event_timezone: string;
  event_status: string;
  ticket_type_id: string;
  ticket_type_name: string;
  ticket_type_price_in_paise: number;
  ticket_type_status: string;
}

export interface WaitlistNotificationItem {
  id: string;
  type: 'waitlist_offered' | 'waitlist_expired';
  entryId: string;
  eventId: string;
  eventTitle: string;
  eventTimezone: string;
  ticketTypeId: string;
  ticketTypeName: string;
  quantity: number;
  bookingId: string | null;
  checkoutPath: string | null;
  offerExpiresAt: string | null;
  createdAt: string;
}

export interface ExpiredOfferMeta {
  waitlistEntryId: string;
  userId: string;
  eventId: string;
  eventTitle: string;
  eventTimezone: string;
  ticketTypeId: string;
  ticketTypeName: string;
  quantity: number;
  bookingId: string | null;
  expiredAt: Date;
}

const RECENT_INACTIVE_DAYS = 30;
const RECENT_NOTIFICATION_DAYS = 7;
const WAITLIST_LIST_LIMIT = 50;
const ALLOWED_WAITLIST_TICKET_STATUSES = new Set(['active', 'sold_out']);

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === '23505' || err.cause?.code === '23505';
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toNullableIsoString(value: Date | string | null): string | null {
  return value === null ? null : toIsoString(value);
}

@Injectable()
export class WaitlistService {
  constructor(private readonly databaseService: DatabaseService) {}

  async join(
    userId: string,
    eventId: string,
    ticketTypeId: string,
    dto: JoinWaitlistDto,
    headerAccessCode?: string,
  ): Promise<WaitlistEntryResponse> {
    if (!Number.isInteger(dto.quantity) || dto.quantity < 1) {
      throw new BadRequestException('Quantity must be an integer of at least 1');
    }

    const now = new Date();
    const suppliedAccessCode = headerAccessCode ?? dto.accessCode;

    return this.databaseService.db.transaction(async (tx) => {
      const [eventRow] = await tx
        .select({
          event: events,
          approvalStatus: organizers.approvalStatus,
        })
        .from(events)
        .innerJoin(organizers, eq(events.organizerId, organizers.id))
        .where(eq(events.id, eventId))
        .limit(1);

      if (
        !eventRow ||
        eventRow.event.status !== 'published' ||
        eventRow.approvalStatus !== 'approved'
      ) {
        throw new NotFoundException('Event is not available for waitlist');
      }

      if (eventRow.event.visibility === 'private') {
        const trimmedCode = suppliedAccessCode?.trim();
        if (
          !trimmedCode ||
          !eventRow.event.accessCodeHash ||
          hashOpaqueToken(trimmedCode) !== eventRow.event.accessCodeHash
        ) {
          throw new ForbiddenException('Valid event access code required');
        }
      }

      if (eventRow.event.startsAt <= now) {
        throw new BadRequestException('Event has already started');
      }

      // Lock the ticket type row with FOR SHARE so concurrent inventory mutations
      // (which acquire FOR NO KEY UPDATE) cannot race with the availability check,
      // while multiple waitlist joins on the same sold-out tier do not block each other.
      const [ticketType] = await tx
        .select()
        .from(ticketTypes)
        .where(
          and(
            eq(ticketTypes.id, ticketTypeId),
            eq(ticketTypes.eventId, eventId),
          ),
        )
        .for('share')
        .limit(1);

      if (!ticketType) {
        throw new NotFoundException('Ticket type not found for this event');
      }

      if (!ALLOWED_WAITLIST_TICKET_STATUSES.has(ticketType.status)) {
        throw new ConflictException(
          `Ticket type "${ticketType.name}" is not available for waitlist`,
        );
      }

      if (ticketType.salesStartAt && ticketType.salesStartAt > now) {
        throw new BadRequestException(
          `Ticket sales for "${ticketType.name}" have not started yet`,
        );
      }

      if (ticketType.salesEndAt && ticketType.salesEndAt <= now) {
        throw new BadRequestException(
          `Ticket sales for "${ticketType.name}" have ended`,
        );
      }

      if (
        dto.quantity < ticketType.minPerOrder ||
        dto.quantity > ticketType.maxPerOrder
      ) {
        throw new BadRequestException(
          `Quantity for "${ticketType.name}" must be between ${ticketType.minPerOrder} and ${ticketType.maxPerOrder}`,
        );
      }

      const available =
        ticketType.quantity -
        ticketType.quantitySold -
        ticketType.quantityReserved;
      if (available > 0) {
        throw new ConflictException(
          `Tickets are still available for "${ticketType.name}"`,
        );
      }

      let created: typeof waitlistEntries.$inferSelect;
      try {
        const [inserted] = await tx
          .insert(waitlistEntries)
          .values({
            eventId,
            ticketTypeId,
            userId,
            quantity: dto.quantity,
            status: 'waiting',
          })
          .returning();
        created = inserted;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(
            'You already have an active waitlist entry for this ticket type',
          );
        }
        throw error;
      }

      // Compute FIFO position inside PostgreSQL to preserve microsecond timestamp precision.
      const positionRows = await tx.execute<{ queue_position: number }>(sql`
        SELECT (1 + COUNT(ahead.id))::int AS queue_position
        FROM waitlist_entries target
        LEFT JOIN waitlist_entries ahead
          ON ahead.ticket_type_id = target.ticket_type_id
          AND ahead.status = 'waiting'
          AND (
            ahead.created_at < target.created_at
            OR (ahead.created_at = target.created_at AND ahead.id < target.id)
          )
        WHERE target.id = ${created.id}
      `);

      const queuePosition = Number(positionRows[0]?.queue_position ?? 1);

      return {
        id: created.id,
        event: {
          id: eventRow.event.id,
          title: eventRow.event.title,
          slug: eventRow.event.slug,
          coverImageUrl: eventRow.event.coverImageUrl,
          startsAt: eventRow.event.startsAt.toISOString(),
          endsAt: eventRow.event.endsAt.toISOString(),
          timezone: eventRow.event.timezone,
          status: eventRow.event.status,
        },
        ticketType: {
          id: ticketType.id,
          name: ticketType.name,
          priceInPaise: ticketType.priceInPaise,
          status: ticketType.status,
        },
        quantity: created.quantity,
        status: created.status,
        queuePosition,
        offerExpiresAt: created.offerExpiresAt
          ? created.offerExpiresAt.toISOString()
          : null,
        offeredBookingId: created.offeredBookingId ?? null,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      };
    });
  }

  async leave(
    userId: string,
    eventId: string,
    ticketTypeId: string,
  ): Promise<WaitlistLeaveResponse> {
    return this.databaseService.db.transaction(async (tx) => {
      const [cancelled] = await tx
        .update(waitlistEntries)
        .set({ status: 'cancelled' })
        .where(
          and(
            eq(waitlistEntries.userId, userId),
            eq(waitlistEntries.eventId, eventId),
            eq(waitlistEntries.ticketTypeId, ticketTypeId),
            eq(waitlistEntries.status, 'waiting'),
          ),
        )
        .returning();

      if (!cancelled) {
        const [offered] = await tx
          .select({ id: waitlistEntries.id })
          .from(waitlistEntries)
          .where(
            and(
              eq(waitlistEntries.userId, userId),
              eq(waitlistEntries.eventId, eventId),
              eq(waitlistEntries.ticketTypeId, ticketTypeId),
              eq(waitlistEntries.status, 'offered'),
            ),
          )
          .limit(1);

        if (offered) {
          throw new ConflictException(
            'Cannot cancel a waitlist entry that currently has an offer',
          );
        }

        throw new NotFoundException('Active waiting waitlist entry not found');
      }

      return {
        id: cancelled.id,
        eventId: cancelled.eventId,
        ticketTypeId: cancelled.ticketTypeId,
        quantity: cancelled.quantity,
        status: cancelled.status,
        queuePosition: null,
        offerExpiresAt: cancelled.offerExpiresAt
          ? cancelled.offerExpiresAt.toISOString()
          : null,
        offeredBookingId: cancelled.offeredBookingId ?? null,
        createdAt: cancelled.createdAt.toISOString(),
        updatedAt: cancelled.updatedAt.toISOString(),
      };
    });
  }

  async listForUser(userId: string): Promise<WaitlistEntryResponse[]> {
    const recentCutoff = new Date(
      Date.now() - RECENT_INACTIVE_DAYS * 24 * 60 * 60 * 1000,
    );

    const rows = await this.databaseService.db.execute<WaitlistListRow>(sql`
      WITH user_waiting_ticket_types AS (
        SELECT DISTINCT ticket_type_id
        FROM waitlist_entries
        WHERE user_id = ${userId}
          AND status = 'waiting'
      ),
      waiting_positions AS (
        SELECT
          we_pos.id,
          ROW_NUMBER() OVER (
            PARTITION BY we_pos.ticket_type_id
            ORDER BY we_pos.created_at ASC, we_pos.id ASC
          )::int AS queue_position
        FROM waitlist_entries we_pos
        INNER JOIN user_waiting_ticket_types uwtt
          ON uwtt.ticket_type_id = we_pos.ticket_type_id
        WHERE we_pos.status = 'waiting'
      )
      SELECT
        we.id,
        we.quantity,
        we.status,
        CASE WHEN we.status = 'waiting' THEN wp.queue_position ELSE NULL END AS queue_position,
        we.offer_expires_at,
        we.offered_booking_id,
        we.created_at,
        we.updated_at,
        e.id AS event_id,
        e.title AS event_title,
        e.slug AS event_slug,
        e.cover_image_url AS event_cover_image_url,
        e.starts_at AS event_starts_at,
        e.ends_at AS event_ends_at,
        e.timezone AS event_timezone,
        e.status AS event_status,
        tt.id AS ticket_type_id,
        tt.name AS ticket_type_name,
        tt.price_in_paise AS ticket_type_price_in_paise,
        tt.status AS ticket_type_status
      FROM waitlist_entries we
      INNER JOIN events e ON e.id = we.event_id
      INNER JOIN ticket_types tt ON tt.id = we.ticket_type_id
      LEFT JOIN waiting_positions wp ON wp.id = we.id
      WHERE we.user_id = ${userId}
        AND (
          we.status IN ('waiting', 'offered')
          OR we.updated_at >= ${recentCutoff.toISOString()}::timestamptz
        )
      ORDER BY
        CASE we.status
          WHEN 'offered' THEN 0
          WHEN 'waiting' THEN 1
          ELSE 2
        END ASC,
        we.created_at DESC,
        we.id DESC
      LIMIT ${WAITLIST_LIST_LIMIT}
    `);

    return rows.map((row) => ({
      id: row.id,
      event: {
        id: row.event_id,
        title: row.event_title,
        slug: row.event_slug,
        coverImageUrl: row.event_cover_image_url,
        startsAt: toIsoString(row.event_starts_at),
        endsAt: toIsoString(row.event_ends_at),
        timezone: row.event_timezone,
        status: row.event_status,
      },
      ticketType: {
        id: row.ticket_type_id,
        name: row.ticket_type_name,
        priceInPaise: Number(row.ticket_type_price_in_paise),
        status: row.ticket_type_status,
      },
      quantity: Number(row.quantity),
      status: row.status,
      queuePosition:
        row.status === 'waiting' && row.queue_position !== null
          ? Number(row.queue_position)
          : null,
      offerExpiresAt: toNullableIsoString(row.offer_expires_at),
      offeredBookingId: row.offered_booking_id ?? null,
      createdAt: toIsoString(row.created_at),
      updatedAt: toIsoString(row.updated_at),
    }));
  }

  /**
   * Returns the configured cutoff (in minutes before event start) after which
   * waitlist offers stop being allocated and released seats return directly to
   * the public pool. Defaults to 0 (stop once the event has started).
   */
  getAllocationCutoffMinutes(): number {
    const raw = process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES;
    if (!raw) {
      return 0;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return 0;
    }
    return parsed;
  }

  /**
   * Atomically allocates released ticket inventory to eligible FIFO waitlist
   * entries inside the caller's PostgreSQL transaction.
   *
   * Lock ordering (matches BookingsService & PaymentsService to avoid deadlocks):
   *   1. bookings (locked by caller when cancelling/expiring a booking)
   *   2. ticket_types (SELECT ... FOR UPDATE here)
   *   3. waitlist_entries (SELECT ... FOR UPDATE SKIP LOCKED here)
   *
   * When `source === 'reserved'` (default), seats offered to the waitlist stay in
   * `ticket_types.quantity_reserved` so they are never visible to public buyers
   * during the 10-minute offer window; only unmatched seats are decremented from
   * `quantity_reserved`.
   *
   * When `source === 'sold'`, `releasedQty` is subtracted from `quantity_sold`
   * and only the matched portion is added to `quantity_reserved`.
   */
  async allocateFromRelease(
    tx: DbTransaction,
    ticketTypeId: string,
    releasedQty: number,
    options: AllocateFromReleaseOptions = {},
  ): Promise<AllocateFromReleaseResult> {
    if (!Number.isInteger(releasedQty) || releasedQty <= 0) {
      return { allocatedOffers: [], returnedToPublic: 0 };
    }

    const now = options.now ?? new Date();
    const source = options.source ?? 'reserved';

    const [ticketType] = await tx
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, ticketTypeId))
      .for('update')
      .limit(1);

    if (!ticketType) {
      return { allocatedOffers: [], returnedToPublic: 0 };
    }

    const [eventRow] = await tx
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        timezone: events.timezone,
        status: events.status,
      })
      .from(events)
      .where(eq(events.id, ticketType.eventId))
      .limit(1);

    const cutoffMs = this.getAllocationCutoffMinutes() * 60_000;
    const isPastCutoff =
      !eventRow ||
      eventRow.status !== 'published' ||
      now.getTime() >= eventRow.startsAt.getTime() - cutoffMs;
    const isTierIneligible =
      ticketType.status === 'paused' ||
      (ticketType.salesEndAt !== null && ticketType.salesEndAt <= now);

    if (isPastCutoff || isTierIneligible) {
      await this.applyReleasedInventoryAdjustment(
        tx,
        ticketTypeId,
        releasedQty,
        0,
        source,
      );
      return { allocatedOffers: [], returnedToPublic: releasedQty };
    }

    let remainingQty = releasedQty;
    const allocatedOffers: AllocatedWaitlistOffer[] = [];
    const offerExpiresAt = new Date(now.getTime() + WAITLIST_OFFER_TTL_MS);

    while (remainingQty > 0) {
      const [candidate] = await tx
        .select()
        .from(waitlistEntries)
        .where(
          and(
            eq(waitlistEntries.ticketTypeId, ticketTypeId),
            eq(waitlistEntries.status, 'waiting'),
            sql`${waitlistEntries.quantity} <= ${remainingQty}`,
          ),
        )
        .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.id))
        .limit(1)
        .for('update', { skipLocked: true });

      if (!candidate) {
        break;
      }

      const unitPriceInPaise = ticketType.priceInPaise;
      const totalPriceInPaise = candidate.quantity * unitPriceInPaise;
      const bookingReference = generateWaitlistBookingReference();

      const [offerBooking] = await tx
        .insert(bookings)
        .values({
          bookingReference,
          userId: candidate.userId,
          eventId: eventRow.id,
          status: 'pending',
          subtotalInPaise: totalPriceInPaise,
          totalInPaise: totalPriceInPaise,
          currency: 'INR',
          expiresAt: offerExpiresAt,
        })
        .returning({ id: bookings.id, bookingReference: bookings.bookingReference });

      await tx.insert(bookingItems).values({
        bookingId: offerBooking.id,
        ticketTypeId: ticketType.id,
        quantity: candidate.quantity,
        unitPriceInPaise,
        totalPriceInPaise,
      });

      await tx
        .update(waitlistEntries)
        .set({
          status: 'offered',
          offerExpiresAt,
          offeredBookingId: offerBooking.id,
        })
        .where(eq(waitlistEntries.id, candidate.id));

      remainingQty -= candidate.quantity;
      allocatedOffers.push({
        waitlistEntryId: candidate.id,
        userId: candidate.userId,
        eventId: eventRow.id,
        eventTitle: eventRow.title,
        eventStartsAt: eventRow.startsAt,
        eventTimezone: eventRow.timezone,
        ticketTypeId: ticketType.id,
        ticketTypeName: ticketType.name,
        quantity: candidate.quantity,
        priceInPaise: unitPriceInPaise,
        bookingId: offerBooking.id,
        bookingReference: offerBooking.bookingReference,
        offerExpiresAt,
      });
    }

    const allocatedQty = releasedQty - remainingQty;
    await this.applyReleasedInventoryAdjustment(
      tx,
      ticketTypeId,
      releasedQty,
      allocatedQty,
      source,
    );

    return {
      allocatedOffers,
      returnedToPublic: remainingQty,
    };
  }

  private async applyReleasedInventoryAdjustment(
    tx: DbTransaction,
    ticketTypeId: string,
    releasedQty: number,
    allocatedQty: number,
    source: 'reserved' | 'sold',
  ): Promise<void> {
    if (source === 'reserved') {
      const returnToPublic = releasedQty - allocatedQty;
      if (returnToPublic > 0) {
        await tx
          .update(ticketTypes)
          .set({
            quantityReserved: sql`GREATEST(0, ${ticketTypes.quantityReserved} - ${returnToPublic})`,
          })
          .where(eq(ticketTypes.id, ticketTypeId));
      }
      return;
    }

    await tx
      .update(ticketTypes)
      .set({
        quantitySold: sql`GREATEST(0, ${ticketTypes.quantitySold} - ${releasedQty})`,
        quantityReserved: sql`${ticketTypes.quantityReserved} + ${allocatedQty}`,
      })
      .where(eq(ticketTypes.id, ticketTypeId));
  }

  /**
   * Transitions an offered waitlist entry linked to `bookingId` to `claimed`
   * when payment on that booking completes. Safe/idempotent if the booking was
   * not created from a waitlist offer or was already claimed.
   */
  async markClaimedForBooking(
    tx: DbTransaction,
    bookingId: string,
  ): Promise<boolean> {
    const [updated] = await tx
      .update(waitlistEntries)
      .set({
        status: 'claimed',
        offerExpiresAt: null,
      })
      .where(
        and(
          eq(waitlistEntries.offeredBookingId, bookingId),
          eq(waitlistEntries.status, 'offered'),
        ),
      )
      .returning({ id: waitlistEntries.id });

    return Boolean(updated);
  }

  /**
   * Transitions an offered waitlist entry linked to `bookingId` to `cancelled`
   * or `expired` when the associated pending offer booking is cancelled/expired.
   * Returns metadata when transitioning to `expired` so callers can dispatch
   * post-commit expiry notifications.
   */
  async markStatusForOfferedBooking(
    tx: DbTransaction,
    bookingId: string,
    status: 'cancelled' | 'expired',
    now = new Date(),
  ): Promise<ExpiredOfferMeta | null> {
    const [updated] = await tx
      .update(waitlistEntries)
      .set({
        status,
        ...(status === 'cancelled' ? { offerExpiresAt: null } : {}),
      })
      .where(
        and(
          eq(waitlistEntries.offeredBookingId, bookingId),
          eq(waitlistEntries.status, 'offered'),
        ),
      )
      .returning();

    if (!updated) {
      return null;
    }

    if (status !== 'expired') {
      return null;
    }

    const [meta] = await tx
      .select({
        eventTitle: events.title,
        eventTimezone: events.timezone,
        ticketTypeName: ticketTypes.name,
      })
      .from(events)
      .innerJoin(ticketTypes, eq(ticketTypes.id, updated.ticketTypeId))
      .where(eq(events.id, updated.eventId))
      .limit(1);

    return {
      waitlistEntryId: updated.id,
      userId: updated.userId,
      eventId: updated.eventId,
      eventTitle: meta?.eventTitle ?? 'Event',
      eventTimezone: meta?.eventTimezone ?? 'Asia/Kolkata',
      ticketTypeId: updated.ticketTypeId,
      ticketTypeName: meta?.ticketTypeName ?? 'Ticket',
      quantity: updated.quantity,
      bookingId: updated.offeredBookingId ?? bookingId,
      expiredAt: now,
    };
  }

  /**
   * Returns actionable in-app waitlist notifications (active offers and
   * recently expired offers) for polling by mobile and web clients.
   */
  async listNotificationsForUser(
    userId: string,
  ): Promise<WaitlistNotificationItem[]> {
    const cutoff = new Date(
      Date.now() - RECENT_NOTIFICATION_DAYS * 24 * 60 * 60 * 1000,
    );

    const rows = await this.databaseService.db.execute<{
      id: string;
      status: 'offered' | 'expired';
      event_id: string;
      event_title: string;
      event_timezone: string;
      ticket_type_id: string;
      ticket_type_name: string;
      quantity: number;
      offered_booking_id: string | null;
      offer_expires_at: Date | string | null;
      updated_at: Date | string;
    }>(sql`
      SELECT
        we.id,
        we.status,
        we.event_id,
        e.title AS event_title,
        e.timezone AS event_timezone,
        we.ticket_type_id,
        tt.name AS ticket_type_name,
        we.quantity,
        we.offered_booking_id,
        we.offer_expires_at,
        we.updated_at
      FROM waitlist_entries we
      INNER JOIN events e ON e.id = we.event_id
      INNER JOIN ticket_types tt ON tt.id = we.ticket_type_id
      WHERE we.user_id = ${userId}
        AND (
          we.status = 'offered'
          OR (we.status = 'expired' AND we.updated_at >= ${cutoff.toISOString()}::timestamptz)
        )
      ORDER BY
        CASE we.status WHEN 'offered' THEN 0 ELSE 1 END ASC,
        we.updated_at DESC
      LIMIT ${WAITLIST_LIST_LIMIT}
    `);

    return rows.map((row) => {
      const bookingId = row.offered_booking_id ?? null;
      return {
        id: `waitlist_${row.status}_${row.id}`,
        type:
          row.status === 'offered' ? 'waitlist_offered' : 'waitlist_expired',
        entryId: row.id,
        eventId: row.event_id,
        eventTitle: row.event_title,
        eventTimezone: row.event_timezone,
        ticketTypeId: row.ticket_type_id,
        ticketTypeName: row.ticket_type_name,
        quantity: Number(row.quantity),
        bookingId,
        checkoutPath:
          row.status === 'offered' && bookingId
            ? `/checkout/${bookingId}`
            : null,
        offerExpiresAt: toNullableIsoString(row.offer_expires_at),
        createdAt: toIsoString(row.updated_at),
      };
    });
  }

  async registerPushToken(
    userId: string,
    expoPushToken: string,
    platform: 'expo' | 'ios' | 'android' = 'expo',
  ): Promise<{ id: string; expoPushToken: string; platform: string }> {
    const [saved] = await this.databaseService.db
      .insert(pushTokens)
      .values({
        userId,
        expoPushToken,
        platform,
      })
      .onConflictDoUpdate({
        target: pushTokens.expoPushToken,
        set: {
          userId,
          platform,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: pushTokens.id,
        expoPushToken: pushTokens.expoPushToken,
        platform: pushTokens.platform,
      });

    return saved;
  }

  async removePushToken(
    userId: string,
    expoPushToken: string,
  ): Promise<{ removed: boolean }> {
    const deleted = await this.databaseService.db
      .delete(pushTokens)
      .where(
        and(
          eq(pushTokens.userId, userId),
          eq(pushTokens.expoPushToken, expoPushToken),
        ),
      )
      .returning({ id: pushTokens.id });

    return { removed: deleted.length > 0 };
  }
}
