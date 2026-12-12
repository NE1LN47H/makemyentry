import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  bookings,
  checkIns,
  events,
  tickets,
  ticketTypes,
  users,
} from '@makemyentry/database';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { CheckInDto } from './dto/check-in.dto.js';

type CheckInOutcome =
  | {
      ok: true;
      ticketId: string;
      ticketCode: string;
      ticketTypeName: string;
      attendeeName: string;
      checkedInAt: Date;
    }
  | {
      ok: false;
      reason: 'invalid' | 'wrong_event' | 'already_used' | 'cancelled';
      checkedInAt?: Date | null;
    };

@Injectable()
export class CheckInService {
  constructor(private readonly databaseService: DatabaseService) {}

  private async ensureOrganizerEvent(organizerId: string, eventId: string) {
    const [event] = await this.databaseService.db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizerId, organizerId)))
      .limit(1);

    if (!event) {
      throw new NotFoundException('Event not found for organizer');
    }
  }

  async checkIn(
    organizerId: string,
    eventId: string,
    staffUserId: string,
    dto: CheckInDto,
  ) {
    const qrToken = dto.qrToken?.trim();
    const ticketCode = dto.ticketCode?.trim().toUpperCase();
    if (!qrToken && !ticketCode) {
      throw new BadRequestException(
        'Either qrToken or ticketCode must be provided',
      );
    }

    await this.ensureOrganizerEvent(organizerId, eventId);

    const outcome: CheckInOutcome =
      await this.databaseService.db.transaction(async (tx) => {
        const rows = qrToken
          ? await tx.execute<{
              id: string;
              ticket_code: string;
              event_id: string;
              ticket_type_id: string;
              user_id: string;
              status: string;
              checked_in_at: Date | null;
            }>(
              sql`SELECT id, ticket_code, event_id, ticket_type_id, user_id, status, checked_in_at FROM tickets WHERE qr_token = ${qrToken} FOR UPDATE`,
            )
          : await tx.execute<{
              id: string;
              ticket_code: string;
              event_id: string;
              ticket_type_id: string;
              user_id: string;
              status: string;
              checked_in_at: Date | null;
            }>(
              sql`SELECT id, ticket_code, event_id, ticket_type_id, user_id, status, checked_in_at FROM tickets WHERE ticket_code = ${ticketCode!} FOR UPDATE`,
            );

        const ticket = rows[0];
        if (!ticket) {
          await tx.insert(checkIns).values({
            ticketId: null,
            eventId,
            staffUserId,
            result: 'invalid',
            scannedReference: ticketCode ?? qrToken?.slice(0, 24) ?? null,
          });
          return { ok: false, reason: 'invalid' };
        }

        if (ticket.event_id !== eventId) {
          await tx.insert(checkIns).values({
            ticketId: ticket.id,
            eventId,
            staffUserId,
            result: 'wrong_event',
            scannedReference: ticket.ticket_code,
          });
          return { ok: false, reason: 'wrong_event' };
        }

        if (ticket.status === 'cancelled') {
          await tx.insert(checkIns).values({
            ticketId: ticket.id,
            eventId,
            staffUserId,
            result: 'cancelled',
            scannedReference: ticket.ticket_code,
          });
          return { ok: false, reason: 'cancelled' };
        }

        if (ticket.status === 'used') {
          await tx.insert(checkIns).values({
            ticketId: ticket.id,
            eventId,
            staffUserId,
            result: 'already_used',
            scannedReference: ticket.ticket_code,
          });
          return {
            ok: false,
            reason: 'already_used',
            checkedInAt: ticket.checked_in_at,
          };
        }

        const now = new Date();
        await tx
          .update(tickets)
          .set({ status: 'used', checkedInAt: now })
          .where(and(eq(tickets.id, ticket.id), eq(tickets.status, 'valid')));

        await tx.insert(checkIns).values({
          ticketId: ticket.id,
          eventId,
          staffUserId,
          result: 'success',
          scannedReference: ticket.ticket_code,
          checkedInAt: now,
        });

        const [tt] = await tx
          .select({ name: ticketTypes.name })
          .from(ticketTypes)
          .where(eq(ticketTypes.id, ticket.ticket_type_id))
          .limit(1);

        const [attendee] = await tx
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, ticket.user_id))
          .limit(1);

        return {
          ok: true,
          ticketId: ticket.id,
          ticketCode: ticket.ticket_code,
          ticketTypeName: tt?.name ?? 'Ticket',
          attendeeName: attendee?.name ?? 'Attendee',
          checkedInAt: now,
        };
      });

    if (!outcome.ok) {
      if (outcome.reason === 'invalid') {
        throw new NotFoundException('Ticket not found');
      }
      if (outcome.reason === 'wrong_event') {
        throw new BadRequestException('Ticket belongs to a different event');
      }
      if (outcome.reason === 'cancelled') {
        throw new ConflictException('Ticket has been cancelled');
      }
      throw new ConflictException('Ticket has already been checked in');
    }

    return {
      status: 'checked_in',
      ticketId: outcome.ticketId,
      ticketCode: outcome.ticketCode,
      ticketTypeName: outcome.ticketTypeName,
      attendeeName: outcome.attendeeName,
      checkedInAt: outcome.checkedInAt,
    };
  }

  async getSummary(organizerId: string, eventId: string) {
    await this.ensureOrganizerEvent(organizerId, eventId);

    const rows = await this.databaseService.db
      .select({
        ticketTypeId: ticketTypes.id,
        name: ticketTypes.name,
        status: tickets.status,
      })
      .from(tickets)
      .innerJoin(ticketTypes, eq(tickets.ticketTypeId, ticketTypes.id))
      .where(eq(tickets.eventId, eventId));

    let totalTickets = 0;
    let checkedInCount = 0;
    const byTypeMap = new Map<
      string,
      { ticketTypeId: string; name: string; total: number; checkedIn: number }
    >();

    for (const row of rows) {
      if (row.status === 'cancelled') continue;
      totalTickets += 1;
      if (row.status === 'used') {
        checkedInCount += 1;
      }

      const entry = byTypeMap.get(row.ticketTypeId) ?? {
        ticketTypeId: row.ticketTypeId,
        name: row.name,
        total: 0,
        checkedIn: 0,
      };
      entry.total += 1;
      if (row.status === 'used') {
        entry.checkedIn += 1;
      }
      byTypeMap.set(row.ticketTypeId, entry);
    }

    return {
      eventId,
      totalTickets,
      checkedInCount,
      remainingCount: totalTickets - checkedInCount,
      byTicketType: Array.from(byTypeMap.values()),
    };
  }

  async listAttendees(organizerId: string, eventId: string, query?: string) {
    await this.ensureOrganizerEvent(organizerId, eventId);

    const trimmed = query?.trim();
    const searchPattern = trimmed ? `%${trimmed}%` : null;

    return this.databaseService.db
      .select({
        ticketId: tickets.id,
        ticketCode: tickets.ticketCode,
        status: tickets.status,
        checkedInAt: tickets.checkedInAt,
        ticketTypeName: ticketTypes.name,
        bookingReference: bookings.bookingReference,
        attendeeName: users.name,
        attendeeEmail: users.email,
      })
      .from(tickets)
      .innerJoin(ticketTypes, eq(tickets.ticketTypeId, ticketTypes.id))
      .innerJoin(bookings, eq(tickets.bookingId, bookings.id))
      .innerJoin(users, eq(tickets.userId, users.id))
      .where(
        searchPattern
          ? and(
              eq(tickets.eventId, eventId),
              or(
                ilike(tickets.ticketCode, searchPattern),
                ilike(bookings.bookingReference, searchPattern),
                ilike(users.name, searchPattern),
                ilike(users.email, searchPattern),
              ),
            )
          : eq(tickets.eventId, eventId),
      )
      .orderBy(desc(tickets.createdAt))
      .limit(100);
  }
}
