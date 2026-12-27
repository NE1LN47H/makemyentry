import {
  bookingItems,
  bookings,
  events,
  organizerMembers,
  organizers,
  payments,
  tickets,
  ticketTypes,
  users,
  webhookEvents,
} from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Payments Orders & Razorpay Webhooks (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  const webhookSecret = 'test-razorpay-webhook-secret-123456';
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
  });

  afterAll(async () => {
    if (createdWebhookEventIds.length > 0) {
      await testDb.db
        .delete(webhookEvents)
        .where(inArray(webhookEvents.providerEventId, createdWebhookEventIds));
    }
    if (createdEventIds.length > 0) {
      await testDb.db
        .delete(tickets)
        .where(inArray(tickets.eventId, createdEventIds));
      const eventBookings = await testDb.db
        .select({ id: bookings.id })
        .from(bookings)
        .where(inArray(bookings.eventId, createdEventIds));
      const bookingIds = eventBookings.map((b) => b.id);
      if (bookingIds.length > 0) {
        await testDb.db
          .delete(payments)
          .where(inArray(payments.bookingId, bookingIds));
        await testDb.db
          .delete(bookingItems)
          .where(inArray(bookingItems.bookingId, bookingIds));
        await testDb.db
          .delete(bookings)
          .where(inArray(bookings.id, bookingIds));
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
      await testDb.db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await testDb?.close();
    await app?.close();
  });

  function signPayload(rawBody: string): string {
    return createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  }

  async function registerAndLogin(label: string) {
    const suffix = randomUUID().slice(0, 8);
    const email = `${label}.${suffix}@example.com`;
    const password = 'StrongPassword!123';
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: `User ${label}`, email, password })
      .expect(201);
    const userId = (reg.body as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      userId,
      accessToken: (login.body as { accessToken: string }).accessToken,
    };
  }

  it('creates order idempotently, rejects invalid signatures/amounts, and confirms booking atomically on valid webhook', async () => {
    const suffix = randomUUID().slice(0, 8);
    const { userId: ownerId, accessToken: ownerToken } =
      await registerAndLogin('pay-owner');
    const { accessToken: attendeeToken } =
      await registerAndLogin('pay-attendee');

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Pay Org ${suffix}`,
        slug: `pay-org-${suffix}`,
        approvalStatus: 'approved',
        createdBy: ownerId,
      })
      .returning();
    createdOrgIds.push(org!.id);

    await testDb.db.insert(organizerMembers).values({
      organizerId: org!.id,
      userId: ownerId,
      role: 'owner',
    });

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org!.id,
        title: `Pay Event ${suffix}`,
        slug: `pay-event-${suffix}`,
        status: 'published',
        visibility: 'public',
        timezone: 'Asia/Kolkata',
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 90_000_000),
        createdBy: ownerId,
      })
      .returning();
    createdEventIds.push(event!.id);

    const [paidTier] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event!.id,
        name: 'VIP Pass',
        priceInPaise: 150000,
        quantity: 10,
      })
      .returning();

    const bookingRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({
        eventId: event!.id,
        items: [{ ticketTypeId: paidTier!.id, quantity: 2 }],
      })
      .expect(201);

    const booking = bookingRes.body.booking as {
      id: string;
      status: string;
      totalInPaise: number;
    };
    const bookingId = booking.id;
    expect(booking.status).toBe('pending');
    expect(booking.totalInPaise).toBe(300000);

    // Order creation is idempotent for the same pending booking
    const order1 = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({ bookingId })
      .expect(201);

    const order2 = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({ bookingId })
      .expect(201);

    expect(order1.body.providerOrderId).toBe(order2.body.providerOrderId);
    const providerOrderId = order1.body.providerOrderId as string;

    // Invalid signature -> 401
    const badPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_bad_${suffix}`,
            order_id: providerOrderId,
            amount: 300000,
            currency: 'INR',
          },
        },
      },
    });
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'invalid-signature')
      .send(badPayload)
      .expect(401);

    // Mismatched amount -> fails payment, keeps booking pending
    const mismatchEventId = `evt_mismatch_${suffix}`;
    createdWebhookEventIds.push(mismatchEventId);
    const mismatchPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_mismatch_${suffix}`,
            order_id: providerOrderId,
            amount: 100,
            currency: 'INR',
          },
        },
      },
    });
    const mismatchRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', mismatchEventId)
      .set('x-razorpay-signature', signPayload(mismatchPayload))
      .send(mismatchPayload)
      .expect(200);
    expect(mismatchRes.body.status).toBe('failed');

    // Valid payment.captured -> confirms booking & converts reserved -> sold
    const validEventId = `evt_valid_${suffix}`;
    createdWebhookEventIds.push(validEventId);
    const validPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_valid_${suffix}`,
            order_id: providerOrderId,
            amount: 300000,
            currency: 'INR',
          },
        },
      },
    });
    const validRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', validEventId)
      .set('x-razorpay-signature', signPayload(validPayload))
      .send(validPayload)
      .expect(200);
    expect(validRes.body).toEqual({ received: true, status: 'processed' });

    // Duplicate webhook -> idempotent no-op
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', validEventId)
      .set('x-razorpay-signature', signPayload(validPayload))
      .send(validPayload)
      .expect(200);
    expect(dupRes.body).toEqual({ received: true, duplicate: true });

    const [confirmedBooking] = await testDb.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    expect(confirmedBooking?.status).toBe('confirmed');
    expect(confirmedBooking?.expiresAt).toBeNull();

    const [updatedTier] = await testDb.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, paidTier!.id));
    expect(updatedTier?.quantityReserved).toBe(0);
    expect(updatedTier?.quantitySold).toBe(2);

    // Expired pending booking should NOT be confirmed by a late webhook
    const expBookingRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({
        eventId: event!.id,
        items: [{ ticketTypeId: paidTier!.id, quantity: 1 }],
      })
      .expect(201);
    const expBookingId = (expBookingRes.body.booking as { id: string }).id;

    const expOrderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({ bookingId: expBookingId })
      .expect(201);

    await testDb.db
      .update(bookings)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(bookings.id, expBookingId));

    const lateEventId = `evt_late_${suffix}`;
    createdWebhookEventIds.push(lateEventId);
    const latePayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_late_${suffix}`,
            order_id: expOrderRes.body.providerOrderId,
            amount: 150000,
            currency: 'INR',
          },
        },
      },
    });
    const lateRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', lateEventId)
      .set('x-razorpay-signature', signPayload(latePayload))
      .send(latePayload)
      .expect(200);
    expect(lateRes.body).toEqual({ received: true, status: 'ignored' });

    const [expiredBooking] = await testDb.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, expBookingId));
    expect(expiredBooking?.status).toBe('expired');

    // Mock confirmation for stub orders in non-production
    const mockBookingRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({
        eventId: event!.id,
        items: [{ ticketTypeId: paidTier!.id, quantity: 1 }],
      })
      .expect(201);
    const mockBookingId = (mockBookingRes.body.booking as { id: string }).id;

    const mockOrderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({ bookingId: mockBookingId })
      .expect(201);
    expect(mockOrderRes.body.keyId).toBe('rzp_test_stub');

    // Different user cannot mock-confirm someone else's booking
    await request(app.getHttpServer())
      .post('/api/v1/payments/orders/mock-confirm')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ bookingId: mockBookingId })
      .expect(404);

    // Owner confirms mock stub order -> booking confirmed & inventory converted
    const mockConfirmRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders/mock-confirm')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({ bookingId: mockBookingId })
      .expect(200);
    expect(mockConfirmRes.body).toEqual({
      bookingId: mockBookingId,
      status: 'confirmed',
    });

    const [mockConfirmedBooking] = await testDb.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, mockBookingId));
    expect(mockConfirmedBooking?.status).toBe('confirmed');
  }, 120_000);
});
