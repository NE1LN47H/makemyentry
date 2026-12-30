import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  bookingItems,
  bookings,
  events,
  ticketTypes,
  waitlistEntries,
} from '@makemyentry/database';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { WaitlistNotificationService } from './waitlist-notification.service.js';
import {
  type AllocatedWaitlistOffer,
  WaitlistService,
} from './waitlist.service.js';

export const WAITLIST_SWEEP_INTERVAL_MS = 30_000;
const DEFAULT_SWEEP_BATCH_SIZE = 100;

export interface ExpiredWaitlistOffer {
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

export interface ExpireOfferResult {
  expired: boolean;
  expiredOffer: ExpiredWaitlistOffer | null;
  allocatedOffers: AllocatedWaitlistOffer[];
  returnedToPublic: number;
}

export interface ExpireDueOffersSummary {
  expiredCount: number;
  expiredOffers: ExpiredWaitlistOffer[];
  allocatedOffers: AllocatedWaitlistOffer[];
  returnedToPublic: number;
}

@Injectable()
export class WaitlistExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WaitlistExpiryService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private isSweeping = false;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly waitlistService: WaitlistService,
    private readonly waitlistNotificationService: WaitlistNotificationService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    this.timer = setInterval(() => {
      void this.runScheduledSweep();
    }, WAITLIST_SWEEP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async runScheduledSweep(): Promise<void> {
    if (this.isSweeping) {
      return;
    }
    this.isSweeping = true;
    try {
      const summary = await this.expireDueOffers();
      if (summary.expiredCount > 0) {
        this.logger.log(
          `Expired ${summary.expiredCount} waitlist offer(s); cascaded ${summary.allocatedOffers.length} offer(s), returned ${summary.returnedToPublic} seat(s) to public pool`,
        );
      }
    } catch (err: unknown) {
      this.logger.error(
        `Failed to expire waitlist offers: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    } finally {
      this.isSweeping = false;
    }
  }

  /**
   * Expires a single overdue waitlist offer and immediately cascades its held
   * seats to the next eligible FIFO waiter (or returns them to public pool if
   * the queue is exhausted).
   *
   * Lock order matches BookingsService & PaymentsService to prevent AB-BA deadlocks:
   *   1. bookings (FOR UPDATE SKIP LOCKED when offeredBookingId is present)
   *   2. waitlist_entries (FOR UPDATE SKIP LOCKED)
   *   3. ticket_types (FOR UPDATE inside allocateFromRelease, sorted by ticketTypeId)
   *
   * If the attendee completes payment right before expiry, the booking row is
   * either locked (skipped cleanly) or already `confirmed` (left untouched).
   */
  async expireOffer(
    entryId: string,
    now = new Date(),
  ): Promise<ExpireOfferResult> {
    const result = await this.databaseService.db.transaction(async (tx) => {
      // Non-locking peek to discover offeredBookingId so locks are acquired in
      // canonical order (bookings -> waitlist_entries -> ticket_types).
      const [peek] = await tx
        .select({
          id: waitlistEntries.id,
          offeredBookingId: waitlistEntries.offeredBookingId,
          status: waitlistEntries.status,
          offerExpiresAt: waitlistEntries.offerExpiresAt,
        })
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, entryId))
        .limit(1);

      if (
        !peek ||
        peek.status !== 'offered' ||
        !peek.offerExpiresAt ||
        peek.offerExpiresAt > now
      ) {
        return {
          expired: false,
          expiredOffer: null,
          allocatedOffers: [],
          returnedToPublic: 0,
        };
      }

      if (peek.offeredBookingId) {
        const lockedBookingRows = await tx.execute<{
          id: string;
          status: string;
        }>(
          sql`SELECT id, status FROM bookings WHERE id = ${peek.offeredBookingId} FOR UPDATE SKIP LOCKED`,
        );
        const lockedBooking = lockedBookingRows[0];

        // Booking is currently locked by another worker/payment or already
        // confirmed/cancelled/expired — never overwrite claimed or double-release.
        if (!lockedBooking || lockedBooking.status !== 'pending') {
          return {
            expired: false,
            expiredOffer: null,
            allocatedOffers: [],
            returnedToPublic: 0,
          };
        }
      }

      const [lockedEntry] = await tx
        .select()
        .from(waitlistEntries)
        .where(
          and(
            eq(waitlistEntries.id, entryId),
            eq(waitlistEntries.status, 'offered'),
            lte(waitlistEntries.offerExpiresAt, now),
          ),
        )
        .for('update', { skipLocked: true })
        .limit(1);

      if (!lockedEntry) {
        return {
          expired: false,
          expiredOffer: null,
          allocatedOffers: [],
          returnedToPublic: 0,
        };
      }

      const [meta] = await tx
        .select({
          eventTitle: events.title,
          eventTimezone: events.timezone,
          ticketTypeName: ticketTypes.name,
        })
        .from(events)
        .innerJoin(
          ticketTypes,
          eq(ticketTypes.id, lockedEntry.ticketTypeId),
        )
        .where(eq(events.id, lockedEntry.eventId))
        .limit(1);

      await tx
        .update(waitlistEntries)
        .set({ status: 'expired' })
        .where(eq(waitlistEntries.id, lockedEntry.id));

      const allocatedOffers: AllocatedWaitlistOffer[] = [];
      let returnedToPublic = 0;

      if (lockedEntry.offeredBookingId) {
        await tx
          .update(bookings)
          .set({ status: 'expired' })
          .where(eq(bookings.id, lockedEntry.offeredBookingId));

        const items = await tx
          .select({
            ticketTypeId: bookingItems.ticketTypeId,
            quantity: bookingItems.quantity,
          })
          .from(bookingItems)
          .where(eq(bookingItems.bookingId, lockedEntry.offeredBookingId))
          .orderBy(asc(bookingItems.ticketTypeId));

        for (const item of items) {
          const allocation = await this.waitlistService.allocateFromRelease(
            tx,
            item.ticketTypeId,
            item.quantity,
            { now, source: 'reserved' },
          );
          allocatedOffers.push(...allocation.allocatedOffers);
          returnedToPublic += allocation.returnedToPublic;
        }
      }

      const expiredOffer: ExpiredWaitlistOffer = {
        waitlistEntryId: lockedEntry.id,
        userId: lockedEntry.userId,
        eventId: lockedEntry.eventId,
        eventTitle: meta?.eventTitle ?? 'Event',
        eventTimezone: meta?.eventTimezone ?? 'Asia/Kolkata',
        ticketTypeId: lockedEntry.ticketTypeId,
        ticketTypeName: meta?.ticketTypeName ?? 'Ticket',
        quantity: lockedEntry.quantity,
        bookingId: lockedEntry.offeredBookingId ?? null,
        expiredAt: now,
      };

      return {
        expired: true,
        expiredOffer,
        allocatedOffers,
        returnedToPublic,
      };
    });

    if (result.expired && result.expiredOffer) {
      await this.waitlistNotificationService.dispatchExpiryNotifications([
        result.expiredOffer,
      ]);
      await this.waitlistNotificationService.dispatchOfferNotifications(
        result.allocatedOffers,
      );
    }

    return result;
  }

  /**
   * Finds all overdue `offered` waitlist entries and expires/cascades each one
   * inside its own atomic transaction using `FOR UPDATE SKIP LOCKED`.
   */
  async expireDueOffers(
    now = new Date(),
    batchSize = DEFAULT_SWEEP_BATCH_SIZE,
  ): Promise<ExpireDueOffersSummary> {
    const candidates = await this.databaseService.db
      .select({ id: waitlistEntries.id })
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.status, 'offered'),
          lte(waitlistEntries.offerExpiresAt, now),
        ),
      )
      .orderBy(asc(waitlistEntries.offerExpiresAt), asc(waitlistEntries.id))
      .limit(batchSize);

    const summary: ExpireDueOffersSummary = {
      expiredCount: 0,
      expiredOffers: [],
      allocatedOffers: [],
      returnedToPublic: 0,
    };

    for (const candidate of candidates) {
      const result = await this.expireOffer(candidate.id, now);
      if (result.expired && result.expiredOffer) {
        summary.expiredCount += 1;
        summary.expiredOffers.push(result.expiredOffer);
        summary.allocatedOffers.push(...result.allocatedOffers);
        summary.returnedToPublic += result.returnedToPublic;
      }
    }

    return summary;
  }
}
