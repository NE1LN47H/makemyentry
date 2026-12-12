import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  bookingItems,
  bookings,
  events,
  tickets,
  ticketTypes,
  users,
  venues,
} from '@makemyentry/database';
import { and, desc, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';
import {
  EMAIL_SENDER,
  type EmailSender,
} from '../notifications/email-sender.interface.js';

export type TicketsDbTransaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];

@Injectable()
export class TicketsService {
  private readonly logger = new Logger(TicketsService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
  ) {}

  /**
   * Sends a booking confirmation email with ticket count and booking reference.
   * Logs and swallows delivery errors so transient email issues never roll back
   * confirmed bookings or trigger webhook retries.
   */
  async sendBookingConfirmationEmail(bookingId: string): Promise<void> {
    try {
      const [row] = await this.databaseService.db
        .select({
          bookingReference: bookings.bookingReference,
          totalInPaise: bookings.totalInPaise,
          userEmail: users.email,
          userName: users.name,
          eventTitle: events.title,
          eventStartsAt: events.startsAt,
        })
        .from(bookings)
        .innerJoin(users, eq(bookings.userId, users.id))
        .innerJoin(events, eq(bookings.eventId, events.id))
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'confirmed')))
        .limit(1);

      if (!row) return;

      const issuedTickets = await this.databaseService.db
        .select({ ticketCode: tickets.ticketCode })
        .from(tickets)
        .where(eq(tickets.bookingId, bookingId));

      const amountLabel =
        row.totalInPaise === 0
          ? 'Free'
          : `INR ${(row.totalInPaise / 100).toFixed(2)}`;

      await this.emailSender.send({
        to: row.userEmail,
        subject: `Booking Confirmed: ${row.eventTitle} (${row.bookingReference})`,
        html: `<p>Hi ${row.userName},</p><p>Your booking <strong>${row.bookingReference}</strong> for <strong>${row.eventTitle}</strong> is confirmed (${issuedTickets.length} ticket(s), ${amountLabel}).</p><p>Open your MakeMyEntry Ticket Wallet to view your QR pass.</p>`,
        text: `Hi ${row.userName}, your booking ${row.bookingReference} for ${row.eventTitle} is confirmed (${issuedTickets.length} ticket(s), ${amountLabel}).`,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send booking confirmation email for ${bookingId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  /**
   * Issues individual digital tickets with opaque, PII-free QR tokens for a
   * confirmed booking. Safe to call multiple times (idempotent).
   */
  async issueTicketsForBooking(
    tx: TicketsDbTransaction,
    bookingId: string,
  ) {
    const existing = await tx
      .select()
      .from(tickets)
      .where(eq(tickets.bookingId, bookingId));

    if (existing.length > 0) {
      return existing;
    }

    const [booking] = await tx
      .select({
        id: bookings.id,
        userId: bookings.userId,
        eventId: bookings.eventId,
        status: bookings.status,
      })
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);

    if (!booking || booking.status !== 'confirmed') {
      return [];
    }

    const items = await tx
      .select({
        id: bookingItems.id,
        ticketTypeId: bookingItems.ticketTypeId,
        quantity: bookingItems.quantity,
      })
      .from(bookingItems)
      .where(eq(bookingItems.bookingId, bookingId));

    const valuesToInsert: Array<typeof tickets.$inferInsert> = [];
    for (const item of items) {
      for (let i = 0; i < item.quantity; i += 1) {
        valuesToInsert.push({
          ticketCode: `MME-TKT-${randomBytes(4).toString('hex').toUpperCase()}`,
          qrToken: `mme_tkt_${randomBytes(24).toString('hex')}`,
          bookingId: booking.id,
          bookingItemId: item.id,
          eventId: booking.eventId,
          ticketTypeId: item.ticketTypeId,
          userId: booking.userId,
          status: 'valid',
        });
      }
    }

    if (valuesToInsert.length === 0) {
      return [];
    }

    return tx.insert(tickets).values(valuesToInsert).returning();
  }

  async listForUser(userId: string) {
    return this.databaseService.db
      .select({
        id: tickets.id,
        ticketCode: tickets.ticketCode,
        qrToken: tickets.qrToken,
        status: tickets.status,
        checkedInAt: tickets.checkedInAt,
        createdAt: tickets.createdAt,
        bookingId: bookings.id,
        bookingReference: bookings.bookingReference,
        eventId: events.id,
        eventTitle: events.title,
        eventSlug: events.slug,
        eventStartsAt: events.startsAt,
        eventEndsAt: events.endsAt,
        eventTimezone: events.timezone,
        eventFormat: events.format,
        venueName: venues.name,
        venueCity: venues.city,
        ticketTypeId: ticketTypes.id,
        ticketTypeName: ticketTypes.name,
        priceInPaise: ticketTypes.priceInPaise,
      })
      .from(tickets)
      .innerJoin(bookings, eq(tickets.bookingId, bookings.id))
      .innerJoin(events, eq(tickets.eventId, events.id))
      .innerJoin(ticketTypes, eq(tickets.ticketTypeId, ticketTypes.id))
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(eq(tickets.userId, userId))
      .orderBy(desc(events.startsAt), desc(tickets.createdAt));
  }

  async getForUser(userId: string, ticketId: string) {
    const [ticket] = await this.databaseService.db
      .select({
        id: tickets.id,
        ticketCode: tickets.ticketCode,
        qrToken: tickets.qrToken,
        status: tickets.status,
        checkedInAt: tickets.checkedInAt,
        createdAt: tickets.createdAt,
        bookingId: bookings.id,
        bookingReference: bookings.bookingReference,
        eventId: events.id,
        eventTitle: events.title,
        eventSlug: events.slug,
        eventStartsAt: events.startsAt,
        eventEndsAt: events.endsAt,
        eventTimezone: events.timezone,
        eventFormat: events.format,
        venueName: venues.name,
        venueAddressLine1: venues.addressLine1,
        venueCity: venues.city,
        ticketTypeId: ticketTypes.id,
        ticketTypeName: ticketTypes.name,
        priceInPaise: ticketTypes.priceInPaise,
      })
      .from(tickets)
      .innerJoin(bookings, eq(tickets.bookingId, bookings.id))
      .innerJoin(events, eq(tickets.eventId, events.id))
      .innerJoin(ticketTypes, eq(tickets.ticketTypeId, ticketTypes.id))
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(and(eq(tickets.id, ticketId), eq(tickets.userId, userId)))
      .limit(1);

    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    return ticket;
  }
}
