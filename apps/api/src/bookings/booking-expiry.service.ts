import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { bookingItems, bookings } from '@makemyentry/database';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';

@Injectable()
export class BookingExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingExpiryService.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly waitlistService: WaitlistService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    this.timer = setInterval(() => {
      void this.releaseExpiredBookings().catch((err: unknown) => {
        this.logger.error(
          `Failed to release expired bookings: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      });
    }, 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async releaseExpiredBooking(bookingId: string, now = new Date()): Promise<boolean> {
    return this.databaseService.db.transaction(async (tx) => {
      // Non-blocking lock prevents concurrent BookingExpiryService and
      // WaitlistExpiryService workers from blocking or double-releasing.
      const lockedRows = await tx.execute<{ id: string }>(
        sql`SELECT id FROM bookings WHERE id = ${bookingId} AND status = 'pending' AND expires_at <= ${now} FOR UPDATE SKIP LOCKED`,
      );
      if (lockedRows.length === 0) {
        return false;
      }

      const [expired] = await tx
        .update(bookings)
        .set({ status: 'expired' })
        .where(
          and(
            eq(bookings.id, bookingId),
            eq(bookings.status, 'pending'),
            lte(bookings.expiresAt, now),
          ),
        )
        .returning({ id: bookings.id });

      if (!expired) {
        return false;
      }

      await this.waitlistService.markStatusForOfferedBooking(
        tx,
        bookingId,
        'expired',
      );

      const items = await tx
        .select({
          ticketTypeId: bookingItems.ticketTypeId,
          quantity: bookingItems.quantity,
        })
        .from(bookingItems)
        .where(eq(bookingItems.bookingId, bookingId))
        .orderBy(asc(bookingItems.ticketTypeId));

      for (const item of items) {
        await this.waitlistService.allocateFromRelease(
          tx,
          item.ticketTypeId,
          item.quantity,
          { now, source: 'reserved' },
        );
      }
      return true;
    });
  }

  async releaseExpiredBookings(now = new Date()): Promise<number> {
    const candidates = await this.databaseService.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(eq(bookings.status, 'pending'), lte(bookings.expiresAt, now)),
      )
      .limit(100);

    let releasedCount = 0;
    for (const candidate of candidates) {
      const released = await this.releaseExpiredBooking(candidate.id, now);
      if (released) {
        releasedCount += 1;
      }
    }

    return releasedCount;
  }
}
