import { vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { WaitlistExpiryService } from './waitlist-expiry.service.js';
import type { WaitlistNotificationService } from './waitlist-notification.service.js';
import type { WaitlistService } from './waitlist.service.js';

function createChain<T>(result: T) {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {
    from: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    for: vi.fn(),
  };
  for (const key of Object.keys(chain)) {
    chain[key].mockReturnValue(chain);
  }
  chain.limit.mockResolvedValue(result);
  return chain;
}

function createMocks() {
  const tx = {
    select: vi.fn(),
    update: vi.fn(),
    execute: vi.fn(),
  };
  const db = {
    select: vi.fn(),
    transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  };
  const allocateFromRelease = vi.fn();
  const dispatchExpiryNotifications = vi.fn().mockResolvedValue(undefined);
  const dispatchOfferNotifications = vi.fn().mockResolvedValue(undefined);
  const databaseService = { db } as unknown as DatabaseService;
  const waitlistService = {
    allocateFromRelease,
  } as unknown as WaitlistService;
  const waitlistNotificationService = {
    dispatchExpiryNotifications,
    dispatchOfferNotifications,
  } as unknown as WaitlistNotificationService;
  const service = new WaitlistExpiryService(
    databaseService,
    waitlistService,
    waitlistNotificationService,
  );
  return {
    service,
    db,
    tx,
    allocateFromRelease,
    dispatchExpiryNotifications,
    dispatchOfferNotifications,
  };
}

describe('WaitlistExpiryService', () => {
  const past = new Date('2026-12-30T09:00:00.000Z');
  const now = new Date('2026-12-30T10:00:00.000Z');

  it('skips entries that are already claimed, cancelled, or not yet expired', async () => {
    const { service, tx, allocateFromRelease } = createMocks();
    tx.select.mockReturnValueOnce(
      createChain([
        {
          id: 'wl-1',
          offeredBookingId: 'bk-1',
          status: 'claimed',
          offerExpiresAt: null,
        },
      ]),
    );

    const res = await service.expireOffer('wl-1', now);
    expect(res).toEqual({
      expired: false,
      expiredOffer: null,
      allocatedOffers: [],
      returnedToPublic: 0,
    });
    expect(tx.execute).not.toHaveBeenCalled();
    expect(allocateFromRelease).not.toHaveBeenCalled();
  });

  it('skips without overwriting when the offered booking is locked or already confirmed', async () => {
    for (const lockedRows of [[], [{ id: 'bk-1', status: 'confirmed' }]]) {
      const { service, tx, allocateFromRelease } = createMocks();
      tx.select.mockReturnValueOnce(
        createChain([
          {
            id: 'wl-1',
            offeredBookingId: 'bk-1',
            status: 'offered',
            offerExpiresAt: past,
          },
        ]),
      );
      tx.execute.mockResolvedValueOnce(lockedRows);

      const res = await service.expireOffer('wl-1', now);
      expect(res.expired).toBe(false);
      expect(tx.update).not.toHaveBeenCalled();
      expect(allocateFromRelease).not.toHaveBeenCalled();
    }
  });

  it('expires an overdue offer, cancels its pending booking, and cascades seats via allocateFromRelease', async () => {
    const { service, tx, allocateFromRelease } = createMocks();
    const cascadedOffer = {
      waitlistEntryId: 'wl-2',
      userId: 'user-2',
      eventId: 'evt-1',
      eventTitle: 'Concert',
      eventStartsAt: new Date('2027-01-10T10:00:00.000Z'),
      eventTimezone: 'Asia/Kolkata',
      ticketTypeId: 'tt-1',
      ticketTypeName: 'GA',
      quantity: 2,
      priceInPaise: 50000,
      bookingId: 'bk-2',
      bookingReference: 'MME-2026-NEXT0001',
      offerExpiresAt: new Date(now.getTime() + 600_000),
    };

    tx.select
      .mockReturnValueOnce(
        createChain([
          {
            id: 'wl-1',
            offeredBookingId: 'bk-1',
            status: 'offered',
            offerExpiresAt: past,
          },
        ]),
      )
      .mockReturnValueOnce(
        createChain([
          {
            id: 'wl-1',
            userId: 'user-1',
            eventId: 'evt-1',
            ticketTypeId: 'tt-1',
            quantity: 2,
            offeredBookingId: 'bk-1',
            status: 'offered',
            offerExpiresAt: past,
          },
        ]),
      )
      .mockReturnValueOnce(
        createChain([
          {
            eventTitle: 'Concert',
            eventTimezone: 'Asia/Kolkata',
            ticketTypeName: 'GA',
          },
        ]),
      )
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi
              .fn()
              .mockResolvedValue([{ ticketTypeId: 'tt-1', quantity: 2 }]),
          }),
        }),
      });

    tx.execute.mockResolvedValueOnce([{ id: 'bk-1', status: 'pending' }]);
    tx.update.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });
    allocateFromRelease.mockResolvedValueOnce({
      allocatedOffers: [cascadedOffer],
      returnedToPublic: 0,
    });

    const res = await service.expireOffer('wl-1', now);
    expect(res.expired).toBe(true);
    expect(res.expiredOffer?.waitlistEntryId).toBe('wl-1');
    expect(res.expiredOffer?.bookingId).toBe('bk-1');
    expect(res.allocatedOffers).toEqual([cascadedOffer]);
    expect(res.returnedToPublic).toBe(0);
    expect(tx.update).toHaveBeenCalledTimes(2);
    expect(allocateFromRelease).toHaveBeenCalledWith(tx, 'tt-1', 2, {
      now,
      source: 'reserved',
    });
  });

  it('aggregates results across all due offers in expireDueOffers', async () => {
    const { service, db } = createMocks();
    db.select.mockReturnValueOnce(
      createChain([{ id: 'wl-1' }, { id: 'wl-2' }]),
    );
    const expireOfferSpy = vi
      .spyOn(service, 'expireOffer')
      .mockResolvedValueOnce({
        expired: true,
        expiredOffer: {
          waitlistEntryId: 'wl-1',
          userId: 'u1',
          eventId: 'e1',
          eventTitle: 'Evt',
          eventTimezone: 'Asia/Kolkata',
          ticketTypeId: 'tt1',
          ticketTypeName: 'GA',
          quantity: 1,
          bookingId: 'bk1',
          expiredAt: now,
        },
        allocatedOffers: [],
        returnedToPublic: 1,
      })
      .mockResolvedValueOnce({
        expired: false,
        expiredOffer: null,
        allocatedOffers: [],
        returnedToPublic: 0,
      });

    const summary = await service.expireDueOffers(now);
    expect(expireOfferSpy).toHaveBeenCalledTimes(2);
    expect(summary.expiredCount).toBe(1);
    expect(summary.returnedToPublic).toBe(1);
  });
});
