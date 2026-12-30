import {
  bookingItems,
  bookings,
  events,
  organizerMembers,
  organizers,
  payments,
  pushTokens,
  tickets,
  ticketTypes,
  users,
  waitlistEntries,
  webhookEvents,
} from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { and, eq, inArray } from 'drizzle-orm';
import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import {
  DEFAULT_JWT_AUDIENCE,
  DEFAULT_JWT_ISSUER,
} from '../../src/auth/auth.constants.js';
import { BookingExpiryService } from '../../src/bookings/booking-expiry.service.js';
import { StubEmailSender } from '../../src/notifications/stub-email.sender.js';
import { StubPushSender } from '../../src/notifications/stub-push.sender.js';
import { PaymentsService } from '../../src/payments/payments.service.js';
import { WaitlistExpiryService } from '../../src/waitlist/waitlist-expiry.service.js';
import {
  WAITLIST_OFFER_TTL_MS,
  WaitlistService,
} from '../../src/waitlist/waitlist.service.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Waitlist allocation, cascading, concurrency & notifications (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  let waitlistService: WaitlistService;
  let waitlistExpiryService: WaitlistExpiryService;
  let bookingExpiryService: BookingExpiryService;
  let paymentsService: PaymentsService;
  let stubEmailSender: StubEmailSender;
  let stubPushSender: StubPushSender;
  let jwtService: JwtService;
  let configService: ConfigService;

  const webhookSecret = 'test-waitlist-webhook-secret-123456';
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdWebhookEventIds: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL ??= resolveTestDatabaseUrl();
    process.env.JWT_ACCESS_SECRET ??=
      'test-only-jwt-access-secret-minimum-32-chars';
    process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;
    testDb = createIntegrationTestDb();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    waitlistService = moduleRef.get(WaitlistService);
    waitlistExpiryService = moduleRef.get(WaitlistExpiryService);
    bookingExpiryService = moduleRef.get(BookingExpiryService);
    paymentsService = moduleRef.get(PaymentsService);
    stubEmailSender = moduleRef.get(StubEmailSender);
    stubPushSender = moduleRef.get(StubPushSender);
    jwtService = moduleRef.get(JwtService);
    configService = moduleRef.get(ConfigService);
  });

  afterAll(async () => {
    if (createdWebhookEventIds.length > 0) {
      await testDb.db
        .delete(webhookEvents)
        .where(inArray(webhookEvents.providerEventId, createdWebhookEventIds));
    }
    if (createdEventIds.length > 0) {
      await testDb.db
        .delete(waitlistEntries)
        .where(inArray(waitlistEntries.eventId, createdEventIds));
      await testDb.db
        .delete(tickets)
        .where(inArray(tickets.eventId, createdEventIds));
      const eventBookings = await testDb.db
        .select({ id: bookings.id })
        .from(bookings)
        .where(inArray(bookings.eventId, createdEventIds));
      const bIds = eventBookings.map((b) => b.id);
      if (bIds.length > 0) {
        await testDb.db
          .delete(payments)
          .where(inArray(payments.bookingId, bIds));
        await testDb.db
          .delete(bookingItems)
          .where(inArray(bookingItems.bookingId, bIds));
        await testDb.db.delete(bookings).where(inArray(bookings.id, bIds));
      }
      await testDb.db
        .delete(ticketTypes)
        .where(inArray(ticketTypes.eventId, createdEventIds));
      await testDb.db
        .delete(events)
        .where(inArray(events.id, createdEventIds));
    }
    if (createdOrgIds.length > 0) {
      await testDb.db
        .delete(organizerMembers)
        .where(inArray(organizerMembers.organizerId, createdOrgIds));
      await testDb.db
        .delete(organizers)
        .where(inArray(organizers.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await testDb.db
        .delete(pushTokens)
        .where(inArray(pushTokens.userId, createdUserIds));
      await testDb.db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await app?.close();
    await testDb?.close();
  });

  function signPayload(rawBody: string): string {
    return createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  }

  async function registerAndLogin(label: string) {
    const suffix = randomUUID().slice(0, 8);
    const email = `${label}.${suffix}@example.com`;
    const [created] = await testDb.db
      .insert(users)
      .values({
        name: `User ${label}`,
        email,
      })
      .returning({ id: users.id });
    createdUserIds.push(created.id);

    const issuer = configService.get<string>('JWT_ISSUER') ?? DEFAULT_JWT_ISSUER;
    const audience =
      configService.get<string>('JWT_AUDIENCE') ?? DEFAULT_JWT_AUDIENCE;
    const accessToken = await jwtService.signAsync(
      { sub: created.id, type: 'access' },
      { issuer, audience },
    );

    return {
      userId: created.id,
      email,
      accessToken,
    };
  }

  async function createApprovedOrgAndEvent(
    hostUserId: string,
    label: string,
    eventOverrides: Partial<typeof events.$inferInsert> = {},
  ) {
    const suffix = randomUUID().slice(0, 8);
    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `WL Alloc Org ${label} ${suffix}`,
        slug: `wl-alloc-org-${label}-${suffix}`,
        approvalStatus: 'approved',
        createdBy: hostUserId,
      })
      .returning();
    createdOrgIds.push(org.id);

    await testDb.db.insert(organizerMembers).values({
      organizerId: org.id,
      userId: hostUserId,
      role: 'owner',
    });

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org.id,
        createdBy: hostUserId,
        title: `WL Alloc Event ${label} ${suffix}`,
        slug: `wl-alloc-evt-${label}-${suffix}`,
        format: 'online',
        status: 'published',
        visibility: 'public',
        timezone: 'Asia/Kolkata',
        startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        endsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3_600_000),
        ...eventOverrides,
      })
      .returning();
    createdEventIds.push(event.id);

    return { org, event };
  }

  async function createTier(
    eventId: string,
    overrides: Partial<typeof ticketTypes.$inferInsert> = {},
  ) {
    const [tt] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId,
        name: `Tier ${randomUUID().slice(0, 6)}`,
        priceInPaise: 50000,
        quantity: 4,
        quantitySold: 0,
        quantityReserved: 0,
        minPerOrder: 1,
        maxPerOrder: 4,
        status: 'active',
        ...overrides,
      })
      .returning();
    return tt;
  }

  /**
   * Verifies the core conservation invariant from #185:
   *   confirmed_tickets + active_holds + public_available == tier_capacity
   */
  async function assertInventoryInvariant(ticketTypeId: string) {
    const [tt] = await testDb.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, ticketTypeId));
    expect(tt).toBeDefined();
    const publicAvailable = tt.quantity - tt.quantitySold - tt.quantityReserved;
    expect(tt.quantitySold).toBeGreaterThanOrEqual(0);
    expect(tt.quantityReserved).toBeGreaterThanOrEqual(0);
    expect(publicAvailable).toBeGreaterThanOrEqual(0);
    expect(tt.quantitySold + tt.quantityReserved + publicAvailable).toBe(
      tt.quantity,
    );
    return { ...tt, publicAvailable };
  }

  it('performs best-fit FIFO allocation, locks offered seats from public buyers, and returns unmatched remainder', async () => {
    stubEmailSender.clear();
    stubPushSender.clear();

    const host = await registerAndLogin('fifo-host');
    const buyer = await registerAndLogin('fifo-buyer');
    const publicBuyer = await registerAndLogin('fifo-public');
    const waiterA = await registerAndLogin('fifo-wa');
    const waiterB = await registerAndLogin('fifo-wb');
    const waiterC = await registerAndLogin('fifo-wc');
    const waiterD = await registerAndLogin('fifo-wd');

    const { event } = await createApprovedOrgAndEvent(host.userId, 'fifo');
    const tt = await createTier(event.id, { quantity: 4 });

    // Buyer reserves all 4 seats (2 in bk1, 2 in bk2) -> tier sold out
    const bk1Res = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({ eventId: event.id, items: [{ ticketTypeId: tt.id, quantity: 2 }] })
      .expect(201);
    const bk1Id = (bk1Res.body as { booking: { id: string } }).booking.id;

    const bk2Res = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .send({ eventId: event.id, items: [{ ticketTypeId: tt.id, quantity: 2 }] })
      .expect(201);
    const bk2Id = (bk2Res.body as { booking: { id: string } }).booking.id;

    // Register Expo push token for Waiter B
    await request(app.getHttpServer())
      .post('/api/v1/waitlist/push-token')
      .set('Authorization', `Bearer ${waiterB.accessToken}`)
      .send({
        expoPushToken: `ExponentPushToken[fifo-${randomUUID().slice(0, 8)}]`,
        platform: 'android',
      })
      .expect(200);

    // Join in order: A(3), B(1), C(2), D(1)
    for (const [waiter, qty] of [
      [waiterA, 3],
      [waiterB, 1],
      [waiterC, 2],
      [waiterD, 1],
    ] as const) {
      await request(app.getHttpServer())
        .post(`/api/v1/events/${event.id}/ticket-types/${tt.id}/waitlist`)
        .set('Authorization', `Bearer ${waiter.accessToken}`)
        .send({ quantity: qty })
        .expect(201);
    }

    // Cancel bk1 (2 seats): A(3) skipped, B(1) offered, C(2) skipped, D(1) offered
    await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bk1Id}/cancel`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);

    const invAfterFirstCancel = await assertInventoryInvariant(tt.id);
    expect(invAfterFirstCancel.publicAvailable).toBe(0);
    expect(invAfterFirstCancel.quantityReserved).toBe(4);

    // Public buyer cannot purchase while offers hold the seats
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${publicBuyer.accessToken}`)
      .send({ eventId: event.id, items: [{ ticketTypeId: tt.id, quantity: 1 }] })
      .expect(409);

    const entries = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.ticketTypeId, tt.id));
    const byUser = new Map(entries.map((e) => [e.userId, e]));
    expect(byUser.get(waiterA.userId)?.status).toBe('waiting');
    expect(byUser.get(waiterC.userId)?.status).toBe('waiting');
    expect(byUser.get(waiterB.userId)?.status).toBe('offered');
    expect(byUser.get(waiterD.userId)?.status).toBe('offered');

    const offerB = byUser.get(waiterB.userId)!;
    expect(offerB.offeredBookingId).toBeTruthy();
    const offerTtlMs =
      offerB.offerExpiresAt!.getTime() - offerB.updatedAt.getTime();
    expect(offerTtlMs).toBeGreaterThan(WAITLIST_OFFER_TTL_MS - 30_000);
    expect(offerTtlMs).toBeLessThanOrEqual(WAITLIST_OFFER_TTL_MS + 30_000);

    // Verify email, push, and in-app polling notifications were emitted
    const emailForB = stubEmailSender.sentMessages.find(
      (m) => m.to === waiterB.email && m.subject.includes('Ticket Available'),
    );
    expect(emailForB).toBeDefined();
    expect(emailForB?.html).toContain(`/checkout/${offerB.offeredBookingId}`);
    expect(emailForB?.html).toContain(offerB.offerExpiresAt!.toISOString());

    const pushForB = stubPushSender.sentMessages.find(
      (p) => p.data?.bookingId === offerB.offeredBookingId,
    );
    expect(pushForB).toBeDefined();

    const notifRes = await request(app.getHttpServer())
      .get('/api/v1/waitlist/notifications')
      .set('Authorization', `Bearer ${waiterB.accessToken}`)
      .expect(200);
    const notifs = (
      notifRes.body as {
        notifications: Array<{ type: string; bookingId: string | null }>;
      }
    ).notifications;
    expect(notifs[0]?.type).toBe('waitlist_offered');
    expect(notifs[0]?.bookingId).toBe(offerB.offeredBookingId);

    // Cancel bk2 (2 seats): C(2) fits exactly! A(3) still waiting
    await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bk2Id}/cancel`)
      .set('Authorization', `Bearer ${buyer.accessToken}`)
      .expect(200);

    const afterSecond = await assertInventoryInvariant(tt.id);
    expect(afterSecond.publicAvailable).toBe(0);

    const [entryC] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.ticketTypeId, tt.id),
          eq(waitlistEntries.userId, waiterC.userId),
        ),
      );
    expect(entryC.status).toBe('offered');

    // Release 2 more seats directly on a fresh tier where only qty 1 waiter exists -> 1 returned to public
    const partialTt = await createTier(event.id, {
      quantity: 2,
      quantityReserved: 2,
    });
    await testDb.db.insert(waitlistEntries).values({
      eventId: event.id,
      ticketTypeId: partialTt.id,
      userId: waiterA.userId,
      quantity: 1,
      status: 'waiting',
    });
    const partialAlloc = await testDb.db.transaction((tx) =>
      waitlistService.allocateFromRelease(tx, partialTt.id, 2),
    );
    expect(partialAlloc.allocatedOffers).toHaveLength(1);
    expect(partialAlloc.returnedToPublic).toBe(1);
    const partialInv = await assertInventoryInvariant(partialTt.id);
    expect(partialInv.quantityReserved).toBe(1);
    expect(partialInv.publicAvailable).toBe(1);
  }, 120_000);

  it('prevents double allocation under simultaneous cancellations and concurrent allocateFromRelease calls', async () => {
    const host = await registerAndLogin('conc-wl-host');
    const buyers = await Promise.all(
      Array.from({ length: 5 }, (_, i) => registerAndLogin(`conc-buyer-${i}`)),
    );
    const waiters = await Promise.all(
      Array.from({ length: 8 }, (_, i) => registerAndLogin(`conc-waiter-${i}`)),
    );

    const { event } = await createApprovedOrgAndEvent(host.userId, 'conc');
    const tt = await createTier(event.id, { quantity: 5 });

    const bookingIds: string[] = [];
    for (const buyer of buyers) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${buyer.accessToken}`)
        .send({
          eventId: event.id,
          items: [{ ticketTypeId: tt.id, quantity: 1 }],
        })
        .expect(201);
      bookingIds.push((res.body as { booking: { id: string } }).booking.id);
    }

    for (const waiter of waiters) {
      await request(app.getHttpServer())
        .post(`/api/v1/events/${event.id}/ticket-types/${tt.id}/waitlist`)
        .set('Authorization', `Bearer ${waiter.accessToken}`)
        .send({ quantity: 1 })
        .expect(201);
    }

    // Simultaneously cancel all 5 bookings
    const cancelResults = await Promise.all(
      bookingIds.map((bkId, i) =>
        request(app.getHttpServer())
          .post(`/api/v1/bookings/${bkId}/cancel`)
          .set('Authorization', `Bearer ${buyers[i].accessToken}`),
      ),
    );
    expect(cancelResults.every((r) => r.status === 200)).toBe(true);

    const entries = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.ticketTypeId, tt.id));
    expect(entries.filter((e) => e.status === 'offered')).toHaveLength(5);
    expect(entries.filter((e) => e.status === 'waiting')).toHaveLength(3);

    const inv = await assertInventoryInvariant(tt.id);
    expect(inv.quantityReserved).toBe(5);
    expect(inv.publicAvailable).toBe(0);

    // Concurrent direct allocateFromRelease calls on a fresh tier
    const directTt = await createTier(event.id, {
      quantity: 6,
      quantityReserved: 6,
    });
    for (const waiter of waiters.slice(0, 3)) {
      await testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: directTt.id,
        userId: waiter.userId,
        quantity: 1,
        status: 'waiting',
      });
    }

    const directResults = await Promise.all(
      Array.from({ length: 6 }, () =>
        testDb.db.transaction((tx) =>
          waitlistService.allocateFromRelease(tx, directTt.id, 1),
        ),
      ),
    );
    const totalOffered = directResults.reduce(
      (sum, r) => sum + r.allocatedOffers.length,
      0,
    );
    const offeredIds = new Set(
      directResults.flatMap((r) =>
        r.allocatedOffers.map((o) => o.waitlistEntryId),
      ),
    );
    expect(totalOffered).toBe(3);
    expect(offeredIds.size).toBe(3);

    const directInv = await assertInventoryInvariant(directTt.id);
    expect(directInv.quantityReserved).toBe(3);
    expect(directInv.publicAvailable).toBe(3);
  }, 120_000);

  it('cascades expired offers across the queue, deduplicates concurrent sweepers, and falls back to public pool', async () => {
    stubEmailSender.clear();
    const host = await registerAndLogin('casc-host');
    const holder = await registerAndLogin('casc-holder');
    const w1 = await registerAndLogin('casc-w1');
    const w2 = await registerAndLogin('casc-w2');

    const { event } = await createApprovedOrgAndEvent(host.userId, 'cascade');
    const tt = await createTier(event.id, { quantity: 1 });

    const bkRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${holder.accessToken}`)
      .send({ eventId: event.id, items: [{ ticketTypeId: tt.id, quantity: 1 }] })
      .expect(201);
    const holderBkId = (bkRes.body as { booking: { id: string } }).booking.id;

    for (const w of [w1, w2]) {
      await request(app.getHttpServer())
        .post(`/api/v1/events/${event.id}/ticket-types/${tt.id}/waitlist`)
        .set('Authorization', `Bearer ${w.accessToken}`)
        .send({ quantity: 1 })
        .expect(201);
    }

    // Cancel holder booking -> w1 offered
    await request(app.getHttpServer())
      .post(`/api/v1/bookings/${holderBkId}/cancel`)
      .set('Authorization', `Bearer ${holder.accessToken}`)
      .expect(200);

    const [entry1Initial] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.ticketTypeId, tt.id),
          eq(waitlistEntries.userId, w1.userId),
        ),
      );
    expect(entry1Initial.status).toBe('offered');

    // Backdate w1 offer & booking so it is expired
    const expiredAt = new Date(Date.now() - 60_000);
    await testDb.db
      .update(waitlistEntries)
      .set({ offerExpiresAt: expiredAt })
      .where(eq(waitlistEntries.id, entry1Initial.id));
    await testDb.db
      .update(bookings)
      .set({ expiresAt: expiredAt })
      .where(eq(bookings.id, entry1Initial.offeredBookingId!));

    // Fire 4 concurrent sweepers (mix of WaitlistExpiryService + BookingExpiryService)
    await Promise.all([
      waitlistExpiryService.expireOffer(entry1Initial.id),
      waitlistExpiryService.expireOffer(entry1Initial.id),
      bookingExpiryService.releaseExpiredBooking(
        entry1Initial.offeredBookingId!,
      ),
      waitlistExpiryService.expireDueOffers(),
    ]);

    const afterFirstCascade = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.ticketTypeId, tt.id));
    const map1 = new Map(afterFirstCascade.map((e) => [e.userId, e]));
    expect(map1.get(w1.userId)?.status).toBe('expired');
    expect(map1.get(w2.userId)?.status).toBe('offered');
    expect((await assertInventoryInvariant(tt.id)).publicAvailable).toBe(0);

    // Expire w2 -> queue exhausted -> seat returns to public availability
    const entry2 = map1.get(w2.userId)!;
    await testDb.db
      .update(waitlistEntries)
      .set({ offerExpiresAt: expiredAt })
      .where(eq(waitlistEntries.id, entry2.id));
    await testDb.db
      .update(bookings)
      .set({ expiresAt: expiredAt })
      .where(eq(bookings.id, entry2.offeredBookingId!));

    const secondSweep = await waitlistExpiryService.expireOffer(entry2.id);
    expect(secondSweep.expired).toBe(true);
    expect(secondSweep.returnedToPublic).toBe(1);

    const [entry1Final] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, entry1Initial.id));
    const [entry2Final] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, entry2.id));
    expect(entry1Final.status).toBe('expired');
    expect(entry2Final.status).toBe('expired');

    const finalInv = await assertInventoryInvariant(tt.id);
    expect(finalInv.quantityReserved).toBe(0);
    expect(finalInv.publicAvailable).toBe(1);

    // Expiry email dispatched for w1
    expect(
      stubEmailSender.sentMessages.some(
        (m) => m.to === w1.email && m.subject.includes('Expired'),
      ),
    ).toBe(true);
  }, 120_000);

  it('handles payment claim vs expiry sweeper race, webhook claim, and failed payment safety', async () => {
    const host = await registerAndLogin('race-host');
    const holder = await registerAndLogin('race-holder');
    const w1 = await registerAndLogin('race-w1');
    const w2 = await registerAndLogin('race-w2');

    const { event } = await createApprovedOrgAndEvent(host.userId, 'race');
    const tt = await createTier(event.id, { quantity: 1, priceInPaise: 50000 });

    const bkRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${holder.accessToken}`)
      .send({ eventId: event.id, items: [{ ticketTypeId: tt.id, quantity: 1 }] })
      .expect(201);
    const holderBkId = (bkRes.body as { booking: { id: string } }).booking.id;

    for (const w of [w1, w2]) {
      await request(app.getHttpServer())
        .post(`/api/v1/events/${event.id}/ticket-types/${tt.id}/waitlist`)
        .set('Authorization', `Bearer ${w.accessToken}`)
        .send({ quantity: 1 })
        .expect(201);
    }

    await request(app.getHttpServer())
      .post(`/api/v1/bookings/${holderBkId}/cancel`)
      .set('Authorization', `Bearer ${holder.accessToken}`)
      .expect(200);

    const [entry1] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(
        and(
          eq(waitlistEntries.ticketTypeId, tt.id),
          eq(waitlistEntries.userId, w1.userId),
        ),
      );
    const offerBkId = entry1.offeredBookingId!;

    // Create stub payment order
    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${w1.accessToken}`)
      .send({ bookingId: offerBkId })
      .expect(201);
    const providerOrderId = (orderRes.body as { providerOrderId: string })
      .providerOrderId;

    // Failed payment webhook must NOT drop the offer or corrupt inventory
    const failEventId = `evt_wl_fail_${randomUUID().slice(0, 8)}`;
    createdWebhookEventIds.push(failEventId);
    const failPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: `pay_fail_${randomUUID().slice(0, 8)}`,
            order_id: providerOrderId,
            error_description: 'Card declined',
          },
        },
      },
    });
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', failEventId)
      .set('x-razorpay-signature', signPayload(failPayload))
      .send(failPayload)
      .expect(200);

    const [stillOffered] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, entry1.id));
    expect(stillOffered.status).toBe('offered');
    expect((await assertInventoryInvariant(tt.id)).quantityReserved).toBe(1);

    // Re-open pending payment order for mock race test
    await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${w1.accessToken}`)
      .send({ bookingId: offerBkId })
      .expect(201);

    // Race payment confirmation and expiry sweeper right on the deadline boundary
    await Promise.allSettled([
      paymentsService.confirmMockOrderForUser(w1.userId, {
        bookingId: offerBkId,
      }),
      waitlistExpiryService.expireOffer(entry1.id),
    ]);

    const [afterRaceEntry] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, entry1.id));
    const [afterRaceBooking] = await testDb.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, offerBkId));

    // Only coherent paired outcomes are permitted
    if (afterRaceBooking.status === 'confirmed') {
      expect(afterRaceEntry.status).toBe('claimed');
      const inv = await assertInventoryInvariant(tt.id);
      expect(inv.quantitySold).toBe(1);
      expect(inv.quantityReserved).toBe(0);
    } else {
      expect(afterRaceBooking.status).toBe('expired');
      expect(afterRaceEntry.status).toBe('expired');
      await assertInventoryInvariant(tt.id);
    }

    // Separate deterministic webhook payment.captured test -> transitions to claimed
    const whTt = await createTier(event.id, { quantity: 1, priceInPaise: 50000 });
    const whBkRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${holder.accessToken}`)
      .send({
        eventId: event.id,
        items: [{ ticketTypeId: whTt.id, quantity: 1 }],
      })
      .expect(201);
    const whWaiter = await registerAndLogin('wh-claim');
    await request(app.getHttpServer())
      .post(`/api/v1/events/${event.id}/ticket-types/${whTt.id}/waitlist`)
      .set('Authorization', `Bearer ${whWaiter.accessToken}`)
      .send({ quantity: 1 })
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/api/v1/bookings/${(whBkRes.body as { booking: { id: string } }).booking.id}/cancel`,
      )
      .set('Authorization', `Bearer ${holder.accessToken}`)
      .expect(200);
    const [whEntry] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.ticketTypeId, whTt.id));
    const whOrderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${whWaiter.accessToken}`)
      .send({ bookingId: whEntry.offeredBookingId! })
      .expect(201);
    const whEventId = `evt_wl_cap_${randomUUID().slice(0, 8)}`;
    createdWebhookEventIds.push(whEventId);
    const whPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_wl_cap_${randomUUID().slice(0, 8)}`,
            order_id: (whOrderRes.body as { providerOrderId: string })
              .providerOrderId,
            amount: 50000,
            currency: 'INR',
          },
        },
      },
    });
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', whEventId)
      .set('x-razorpay-signature', signPayload(whPayload))
      .send(whPayload)
      .expect(200);

    const [claimedEntry] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, whEntry.id));
    expect(claimedEntry.status).toBe('claimed');
    const whInv = await assertInventoryInvariant(whTt.id);
    expect(whInv.quantitySold).toBe(1);
    expect(whInv.quantityReserved).toBe(0);
  }, 120_000);

  it('respects event-start cutoff window and isolates notification failures from allocation transactions', async () => {
    const prevCutoff = process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES;
    process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES = '60';
    try {
      const host = await registerAndLogin('cut-host');
      const waiter = await registerAndLogin('cut-waiter');
      const buyer = await registerAndLogin('cut-buyer');

      const { event: soonEvent } = await createApprovedOrgAndEvent(
        host.userId,
        'cutoff',
        {
          startsAt: new Date(Date.now() + 30 * 60 * 1000),
          endsAt: new Date(Date.now() + 120 * 60 * 1000),
        },
      );
      const soonTt = await createTier(soonEvent.id, {
        quantity: 1,
        quantityReserved: 1,
      });
      await testDb.db.insert(waitlistEntries).values({
        eventId: soonEvent.id,
        ticketTypeId: soonTt.id,
        userId: waiter.userId,
        quantity: 1,
        status: 'waiting',
      });

      const cutoffRes = await testDb.db.transaction((tx) =>
        waitlistService.allocateFromRelease(tx, soonTt.id, 1),
      );
      expect(cutoffRes.allocatedOffers).toEqual([]);
      expect(cutoffRes.returnedToPublic).toBe(1);
      const soonInv = await assertInventoryInvariant(soonTt.id);
      expect(soonInv.publicAvailable).toBe(1);

      // Notification failure isolation: temporarily make StubEmailSender throw
      const { event: normEvent } = await createApprovedOrgAndEvent(
        host.userId,
        'notif-fail',
      );
      const normTt = await createTier(normEvent.id, { quantity: 1 });
      const bkRes = await request(app.getHttpServer())
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${buyer.accessToken}`)
        .send({
          eventId: normEvent.id,
          items: [{ ticketTypeId: normTt.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(
          `/api/v1/events/${normEvent.id}/ticket-types/${normTt.id}/waitlist`,
        )
        .set('Authorization', `Bearer ${waiter.accessToken}`)
        .send({ quantity: 1 })
        .expect(201);

      const originalSend = stubEmailSender.send.bind(stubEmailSender);
      stubEmailSender.send = async () => {
        throw new Error('Simulated email outage');
      };
      try {
        await request(app.getHttpServer())
          .post(
            `/api/v1/bookings/${(bkRes.body as { booking: { id: string } }).booking.id}/cancel`,
          )
          .set('Authorization', `Bearer ${buyer.accessToken}`)
          .expect(200);
      } finally {
        stubEmailSender.send = originalSend;
      }

      const [allocatedDespiteEmailError] = await testDb.db
        .select()
        .from(waitlistEntries)
        .where(eq(waitlistEntries.ticketTypeId, normTt.id));
      expect(allocatedDespiteEmailError.status).toBe('offered');
      await assertInventoryInvariant(normTt.id);
    } finally {
      if (prevCutoff === undefined) {
        delete process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES;
      } else {
        process.env.WAITLIST_ALLOCATION_CUTOFF_MINUTES = prevCutoff;
      }
    }
  }, 120_000);
});
