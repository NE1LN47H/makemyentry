import {
  bookingItems,
  bookings,
  checkIns,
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
import { inArray } from 'drizzle-orm';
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

describe('Tickets Issuance, Wallet & Staff Check-in (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  const webhookSecret = 'test-razorpay-webhook-secret-tickets';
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
        .delete(checkIns)
        .where(inArray(checkIns.eventId, createdEventIds));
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
    await app?.close();
    await testDb?.close();
  });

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
      email,
      accessToken: (login.body as { accessToken: string }).accessToken,
    };
  }

  it('issues tickets on free & paid confirmation, enforces wallet IDOR, and performs single-use check-in', async () => {
    const suffix = randomUUID().slice(0, 8);
    const staff = await registerAndLogin('tkt-staff');
    const attendee = await registerAndLogin('tkt-attendee');
    const stranger = await registerAndLogin('tkt-stranger');

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Tkt Org ${suffix}`,
        slug: `tkt-org-${suffix}`,
        approvalStatus: 'approved',
        createdBy: staff.userId,
      })
      .returning();
    createdOrgIds.push(org!.id);

    await testDb.db.insert(organizerMembers).values({
      organizerId: org!.id,
      userId: staff.userId,
      role: 'staff',
    });

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org!.id,
        title: `Tkt Event ${suffix}`,
        slug: `tkt-event-${suffix}`,
        status: 'published',
        visibility: 'public',
        timezone: 'Asia/Kolkata',
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 90_000_000),
        createdBy: staff.userId,
      })
      .returning();
    createdEventIds.push(event!.id);

    const [freeTier] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event!.id,
        name: 'Free Entry',
        priceInPaise: 0,
        quantity: 10,
      })
      .returning();

    const [paidTier] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event!.id,
        name: 'Gold Pass',
        priceInPaise: 100000,
        quantity: 10,
      })
      .returning();

    // 1. Free booking issues 2 tickets immediately
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendee.accessToken}`)
      .send({
        eventId: event!.id,
        items: [{ ticketTypeId: freeTier!.id, quantity: 2 }],
      })
      .expect(201);

    const walletAfterFree = await request(app.getHttpServer())
      .get('/api/v1/tickets')
      .set('Authorization', `Bearer ${attendee.accessToken}`)
      .expect(200);
    expect(walletAfterFree.body.tickets).toHaveLength(2);

    // 2. Paid booking does not issue tickets until webhook confirms
    const paidBookingRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendee.accessToken}`)
      .send({
        eventId: event!.id,
        items: [{ ticketTypeId: paidTier!.id, quantity: 1 }],
      })
      .expect(201);
    const paidBookingId = paidBookingRes.body.booking.id as string;

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${attendee.accessToken}`)
      .send({ bookingId: paidBookingId })
      .expect(201);

    const webhookEventId = `evt_tkt_${suffix}`;
    createdWebhookEventIds.push(webhookEventId);
    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_tkt_${suffix}`,
            order_id: orderRes.body.providerOrderId,
            amount: 100000,
            currency: 'INR',
          },
        },
      },
    });
    const sig = createHmac('sha256', webhookSecret)
      .update(payload)
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', webhookEventId)
      .set('x-razorpay-signature', sig)
      .send(payload)
      .expect(200);

    const walletAfterPaid = await request(app.getHttpServer())
      .get('/api/v1/tickets')
      .set('Authorization', `Bearer ${attendee.accessToken}`)
      .expect(200);
    expect(walletAfterPaid.body.tickets).toHaveLength(3);

    const firstTicket = walletAfterPaid.body.tickets[0] as {
      id: string;
      qrToken: string;
      ticketCode: string;
    };
    expect(firstTicket.qrToken).toMatch(/^mme_tkt_/);
    expect(firstTicket.qrToken).not.toContain(attendee.email);

    // Wallet IDOR: stranger cannot read attendee's ticket
    await request(app.getHttpServer())
      .get(`/api/v1/tickets/${firstTicket.id}`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(404);

    // Non-staff cannot check in
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${org!.id}/events/${event!.id}/check-in`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .send({ qrToken: firstTicket.qrToken })
      .expect(403);

    // Staff checks in first ticket
    const checkIn1 = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${org!.id}/events/${event!.id}/check-in`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ qrToken: firstTicket.qrToken })
      .expect(200);
    expect(checkIn1.body.status).toBe('checked_in');
    expect(checkIn1.body.ticketCode).toBe(firstTicket.ticketCode);

    // Duplicate scan rejected with 409
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${org!.id}/events/${event!.id}/check-in`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ ticketCode: firstTicket.ticketCode })
      .expect(409);

    // Invalid ticket rejected with 404
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${org!.id}/events/${event!.id}/check-in`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ qrToken: 'mme_tkt_nonexistent' })
      .expect(404);

    // Summary & attendee search
    const summaryRes = await request(app.getHttpServer())
      .get(
        `/api/v1/organizers/${org!.id}/events/${event!.id}/check-in/summary`,
      )
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .expect(200);
    expect(summaryRes.body.totalTickets).toBe(3);
    expect(summaryRes.body.checkedInCount).toBe(1);
    expect(summaryRes.body.remainingCount).toBe(2);

    const attendeesRes = await request(app.getHttpServer())
      .get(
        `/api/v1/organizers/${org!.id}/events/${event!.id}/check-in/attendees?q=${encodeURIComponent(firstTicket.ticketCode)}`,
      )
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .expect(200);
    expect(attendeesRes.body.attendees).toHaveLength(1);
    expect(attendeesRes.body.attendees[0].status).toBe('used');
  }, 120_000);
});
