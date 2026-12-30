import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { vi } from 'vitest';
import { hashOpaqueToken } from '../auth/auth.constants.js';
import type { DatabaseService } from '../database/database.service.js';
import { JoinWaitlistDto } from './dto/join-waitlist.dto.js';
import { WaitlistService } from './waitlist.service.js';

function createQueryChain<T>(result: T) {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {
    from: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    limit: vi.fn(),
  };
  for (const key of Object.keys(chain)) {
    chain[key].mockReturnValue(chain);
  }
  chain.limit.mockResolvedValue(result);
  return chain;
}

function createMockDb(txOverrides: Record<string, unknown> = {}) {
  const tx = {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    execute: vi.fn(),
    ...txOverrides,
  };
  const db = {
    transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
    execute: vi.fn(),
  };
  return {
    db,
    tx,
    databaseService: { db } as unknown as DatabaseService,
  };
}

describe('JoinWaitlistDto', () => {
  it('accepts valid positive integer quantity and optional accessCode', async () => {
    const dto = plainToInstance(JoinWaitlistDto, {
      quantity: 2,
      accessCode: 'SECRET123',
    });
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects quantity below 1, non-integers, and unknown fields like userId', async () => {
    for (const payload of [
      { quantity: 0 },
      { quantity: -1 },
      { quantity: 1.5 },
      { quantity: '2' },
      { quantity: 1, userId: '00000000-0000-0000-0000-000000000001' },
    ]) {
      const dto = plainToInstance(JoinWaitlistDto, payload);
      const errors = await validate(dto, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      expect(errors.length).toBeGreaterThan(0);
    }
  });
});

describe('WaitlistService', () => {
  const now = new Date();
  const futureStart = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const futureEnd = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000);

  const baseEvent = {
    id: 'event-1',
    organizerId: 'org-1',
    title: 'Sold Out Fest',
    slug: 'sold-out-fest',
    coverImageUrl: null,
    status: 'published',
    visibility: 'public',
    accessCodeHash: null as string | null,
    startsAt: futureStart,
    endsAt: futureEnd,
    timezone: 'Asia/Kolkata',
  };

  const baseTicketType = {
    id: 'tt-1',
    eventId: 'event-1',
    name: 'General Admission',
    priceInPaise: 50000,
    quantity: 10,
    quantitySold: 10,
    quantityReserved: 0,
    minPerOrder: 1,
    maxPerOrder: 4,
    salesStartAt: null as Date | null,
    salesEndAt: null as Date | null,
    status: 'active',
  };

  const createdRow = {
    id: 'wl-1',
    eventId: 'event-1',
    ticketTypeId: 'tt-1',
    userId: 'user-1',
    quantity: 2,
    status: 'waiting' as const,
    offerExpiresAt: null,
    offeredBookingId: null,
    createdAt: now,
    updatedAt: now,
  };

  function setupJoin(
    eventRow: unknown[] = [{ event: baseEvent, approvalStatus: 'approved' }],
    ticketTypeRow: unknown[] = [baseTicketType],
  ) {
    const { databaseService, tx } = createMockDb();
    tx.select
      .mockReturnValueOnce(createQueryChain(eventRow))
      .mockReturnValueOnce(createQueryChain(ticketTypeRow));
    const service = new WaitlistService(databaseService);
    return { service, tx };
  }

  it('joins a sold-out published event and returns mapped response with FIFO queuePosition', async () => {
    const { service, tx } = setupJoin();
    const returning = vi.fn().mockResolvedValue([createdRow]);
    const values = vi.fn().mockReturnValue({ returning });
    tx.insert.mockReturnValue({ values });
    tx.execute.mockResolvedValue([{ queue_position: 3 }]);

    const result = await service.join('user-1', 'event-1', 'tt-1', {
      quantity: 2,
    });

    expect(result).toEqual({
      id: 'wl-1',
      event: {
        id: 'event-1',
        title: 'Sold Out Fest',
        slug: 'sold-out-fest',
        coverImageUrl: null,
        startsAt: futureStart.toISOString(),
        endsAt: futureEnd.toISOString(),
        timezone: 'Asia/Kolkata',
        status: 'published',
      },
      ticketType: {
        id: 'tt-1',
        name: 'General Admission',
        priceInPaise: 50000,
        status: 'active',
      },
      quantity: 2,
      status: 'waiting',
      queuePosition: 3,
      offerExpiresAt: null,
      offeredBookingId: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    expect(values).toHaveBeenCalledWith({
      eventId: 'event-1',
      ticketTypeId: 'tt-1',
      userId: 'user-1',
      quantity: 2,
      status: 'waiting',
    });
    expect(JSON.stringify(result)).not.toContain('accessCodeHash');
  });

  it('rejects missing, unpublished, or unapproved events with 404', async () => {
    for (const rows of [
      [],
      [{ event: { ...baseEvent, status: 'draft' }, approvalStatus: 'approved' }],
      [{ event: baseEvent, approvalStatus: 'pending' }],
    ]) {
      const { service } = setupJoin(rows);
      await expect(
        service.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('enforces private event access codes', async () => {
    const privateEvent = {
      ...baseEvent,
      visibility: 'private',
      accessCodeHash: hashOpaqueToken('VIP-CODE'),
    };
    const { service } = setupJoin([
      { event: privateEvent, approvalStatus: 'approved' },
    ]);
    await expect(
      service.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const { service: wrongCodeService } = setupJoin([
      { event: privateEvent, approvalStatus: 'approved' },
    ]);
    await expect(
      wrongCodeService.join(
        'user-1',
        'event-1',
        'tt-1',
        { quantity: 1 },
        'WRONG',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects events that have already started with 400', async () => {
    const { service } = setupJoin([
      {
        event: {
          ...baseEvent,
          startsAt: new Date(now.getTime() - 60_000),
        },
        approvalStatus: 'approved',
      },
    ]);
    await expect(
      service.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects ticket types that are missing/mismatched (404) or paused (409)', async () => {
    const { service: missing } = setupJoin(undefined, []);
    await expect(
      missing.join('user-1', 'event-1', 'tt-other', { quantity: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const { service: paused } = setupJoin(undefined, [
      { ...baseTicketType, status: 'paused' },
    ]);
    await expect(
      paused.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects sales not started, sales ended, and quantity outside min/max with 400', async () => {
    const { service: notStarted } = setupJoin(undefined, [
      {
        ...baseTicketType,
        salesStartAt: new Date(now.getTime() + 60_000),
      },
    ]);
    await expect(
      notStarted.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const { service: ended } = setupJoin(undefined, [
      {
        ...baseTicketType,
        salesEndAt: new Date(now.getTime() - 60_000),
      },
    ]);
    await expect(
      ended.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const { service: belowMin } = setupJoin(undefined, [
      { ...baseTicketType, minPerOrder: 2, maxPerOrder: 4 },
    ]);
    await expect(
      belowMin.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const { service: aboveMax } = setupJoin(undefined, [
      { ...baseTicketType, minPerOrder: 1, maxPerOrder: 2 },
    ]);
    await expect(
      aboveMax.join('user-1', 'event-1', 'tt-1', { quantity: 3 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects joining when ticket tier still has available capacity (409)', async () => {
    const { service } = setupJoin(undefined, [
      { ...baseTicketType, quantity: 10, quantitySold: 9, quantityReserved: 0 },
    ]);
    await expect(
      service.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps PostgreSQL unique violation 23505 (direct or wrapped cause) to 409', async () => {
    for (const pgError of [
      { code: '23505' },
      { cause: { code: '23505' } },
    ]) {
      const { service, tx } = setupJoin();
      tx.insert.mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(pgError),
        }),
      });
      await expect(
        service.join('user-1', 'event-1', 'tt-1', { quantity: 1 }),
      ).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('cancels waiting entries, rejects offered entries with 409, and returns 404 when missing', async () => {
    const { databaseService, tx } = createMockDb();
    tx.update.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi
            .fn()
            .mockResolvedValue([{ ...createdRow, status: 'cancelled' }]),
        }),
      }),
    });
    const service = new WaitlistService(databaseService);

    const cancelled = await service.leave('user-1', 'event-1', 'tt-1');
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.queuePosition).toBeNull();

    // Offered entry -> 409 Conflict
    tx.update.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    tx.select.mockReturnValueOnce(createQueryChain([{ id: 'wl-offered' }]));
    await expect(
      service.leave('user-1', 'event-1', 'tt-1'),
    ).rejects.toBeInstanceOf(ConflictException);

    // Missing / already cancelled / other user's entry -> 404 NotFound
    tx.update.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    tx.select.mockReturnValueOnce(createQueryChain([]));
    await expect(
      service.leave('user-1', 'event-1', 'tt-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps listForUser rows with queuePosition only for waiting entries', async () => {
    const { databaseService, db } = createMockDb();
    const offerExpiry = new Date(now.getTime() + 15 * 60_000);
    db.execute.mockResolvedValue([
      {
        id: 'wl-offered',
        quantity: 2,
        status: 'offered',
        queue_position: 1,
        offer_expires_at: offerExpiry,
        offered_booking_id: 'booking-1',
        created_at: now,
        updated_at: now,
        event_id: 'event-1',
        event_title: 'Event 1',
        event_slug: 'event-1',
        event_cover_image_url: null,
        event_starts_at: futureStart,
        event_ends_at: futureEnd,
        event_timezone: 'Asia/Kolkata',
        event_status: 'published',
        ticket_type_id: 'tt-1',
        ticket_type_name: 'GA',
        ticket_type_price_in_paise: 50000,
        ticket_type_status: 'sold_out',
      },
      {
        id: 'wl-waiting',
        quantity: 1,
        status: 'waiting',
        queue_position: 2,
        offer_expires_at: null,
        offered_booking_id: null,
        created_at: now,
        updated_at: now,
        event_id: 'event-1',
        event_title: 'Event 1',
        event_slug: 'event-1',
        event_cover_image_url: null,
        event_starts_at: futureStart,
        event_ends_at: futureEnd,
        event_timezone: 'Asia/Kolkata',
        event_status: 'published',
        ticket_type_id: 'tt-1',
        ticket_type_name: 'GA',
        ticket_type_price_in_paise: 50000,
        ticket_type_status: 'sold_out',
      },
    ]);

    const service = new WaitlistService(databaseService);
    const entries = await service.listForUser('user-1');

    expect(entries).toHaveLength(2);
    expect(entries[0].queuePosition).toBeNull();
    expect(entries[0].offerExpiresAt).toBe(offerExpiry.toISOString());
    expect(entries[0].offeredBookingId).toBe('booking-1');
    expect(entries[1].queuePosition).toBe(2);
    expect(entries[1].offerExpiresAt).toBeNull();
    expect(entries[1].offeredBookingId).toBeNull();
  });

  it('allocates best-fit FIFO offers, keeps offered seats reserved, and returns unmatched remainder', async () => {
    const { databaseService, tx } = createMockDb();
    const offerBaseNow = new Date('2026-12-30T10:00:00.000Z');
    const eventRow = {
      id: 'event-1',
      title: 'Concert',
      startsAt: new Date('2027-01-10T10:00:00.000Z'),
      timezone: 'Asia/Kolkata',
      status: 'published',
    };
    const ttRow = {
      ...baseTicketType,
      priceInPaise: 75000,
      quantity: 10,
      quantitySold: 7,
      quantityReserved: 3,
      salesEndAt: null,
    };

    const waitingEntry2 = {
      id: 'wl-2',
      eventId: 'event-1',
      ticketTypeId: 'tt-1',
      userId: 'user-2',
      quantity: 2,
      status: 'waiting' as const,
      createdAt: new Date('2026-12-30T09:05:00.000Z'),
    };

    tx.select
      .mockReturnValueOnce(createQueryChain([ttRow]))
      .mockReturnValueOnce(createQueryChain([eventRow]))
      .mockReturnValueOnce(
        Object.assign(createQueryChain([]), {
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([waitingEntry2]),
            }),
          }),
        }),
      )
      .mockReturnValueOnce(
        Object.assign(createQueryChain([]), {
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              for: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      );

    tx.insert
      .mockReturnValueOnce({
        values: vi.fn().mockReturnValue({
          returning: vi
            .fn()
            .mockResolvedValue([
              { id: 'offer-bk-1', bookingReference: 'MME-2026-ABCD1234' },
            ]),
        }),
      })
      .mockReturnValueOnce({
        values: vi.fn().mockResolvedValue(undefined),
      });

    const updateWhere = vi.fn().mockResolvedValue(undefined);
    tx.update.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: updateWhere,
      }),
    });

    const service = new WaitlistService(databaseService);
    const result = await service.allocateFromRelease(
      tx as never,
      'tt-1',
      3,
      { now: offerBaseNow, source: 'reserved' },
    );

    expect(result.allocatedOffers).toHaveLength(1);
    expect(result.returnedToPublic).toBe(1);
    expect(result.allocatedOffers[0]).toMatchObject({
      waitlistEntryId: 'wl-2',
      userId: 'user-2',
      bookingId: 'offer-bk-1',
      quantity: 2,
      priceInPaise: 75000,
    });
    expect(result.allocatedOffers[0]?.offerExpiresAt.toISOString()).toBe(
      new Date(offerBaseNow.getTime() + 10 * 60 * 1000).toISOString(),
    );
    // Called twice: once to mark waitlist entry 'offered', once to return 1 unmatched seat
    expect(tx.update).toHaveBeenCalledTimes(2);
  });

  it('stops allocating inside the configured event-start cutoff window and returns all seats to public pool', async () => {
    const previousCutoff = process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES;
    process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES = '60';
    try {
      const { databaseService, tx } = createMockDb();
      const nearStartNow = new Date('2027-01-10T09:30:00.000Z');
      tx.select
        .mockReturnValueOnce(createQueryChain([baseTicketType]))
        .mockReturnValueOnce(
          createQueryChain([
            {
              id: 'event-1',
              title: 'Concert',
              startsAt: new Date('2027-01-10T10:00:00.000Z'),
              timezone: 'Asia/Kolkata',
              status: 'published',
            },
          ]),
        );
      tx.update.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const service = new WaitlistService(databaseService);
      const result = await service.allocateFromRelease(tx as never, 'tt-1', 2, {
        now: nearStartNow,
      });

      expect(result.allocatedOffers).toEqual([]);
      expect(result.returnedToPublic).toBe(2);
      expect(tx.insert).not.toHaveBeenCalled();
      expect(tx.update).toHaveBeenCalledTimes(1);
    } finally {
      if (previousCutoff === undefined) {
        delete process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES;
      } else {
        process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES = previousCutoff;
      }
    }
  });

  it('returns immediately when releasedQty <= 0 and supports markClaimedForBooking', async () => {
    const { databaseService, tx } = createMockDb();
    const service = new WaitlistService(databaseService);

    const noop = await service.allocateFromRelease(tx as never, 'tt-1', 0);
    expect(noop).toEqual({ allocatedOffers: [], returnedToPublic: 0 });
    expect(tx.select).not.toHaveBeenCalled();

    tx.update.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 'wl-1' }]),
        }),
      }),
    });
    expect(await service.markClaimedForBooking(tx as never, 'bk-1')).toBe(true);

    tx.update.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    expect(await service.markClaimedForBooking(tx as never, 'bk-none')).toBe(
      false,
    );
  });
});
