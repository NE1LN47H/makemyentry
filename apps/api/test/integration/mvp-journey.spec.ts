import {
  bookingItems,
  bookings,
  checkIns,
  events,
  organizerMembers,
  organizers,
  payments,
  platformAdmins,
  tickets,
  ticketTypes,
  users,
  venues,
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

describe('MakeMyEntry Full MVP Journey (E2E)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  const webhookSecret = 'e2e-razorpay-webhook-secret';
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdWebhookIds: string[] = [];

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
    if (createdWebhookIds.length > 0) {
      await testDb.db
        .delete(webhookEvents)
        .where(inArray(webhookEvents.providerEventId, createdWebhookIds));
    }
    if (createdEventIds.length > 0) {
      await testDb.db
        .delete(checkIns)
        .where(inArray(checkIns.eventId, createdEventIds));
      await testDb.db
        .delete(tickets)
        .where(inArray(tickets.eventId, createdEventIds));
      const bks = await testDb.db
        .select({ id: bookings.id })
        .from(bookings)
        .where(inArray(bookings.eventId, createdEventIds));
      const bIds = bks.map((b) => b.id);
      if (bIds.length > 0) {
        await testDb.db
          .delete(payments)
          .where(inArray(payments.bookingId, bIds));
        await testDb.db
          .delete(bookingItems)
          .where(inArray(bookingItems.bookingId, bIds));
        await testDb.db
          .delete(bookings)
          .where(inArray(bookings.id, bIds));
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
        .delete(venues)
        .where(inArray(venues.organizerId, createdOrgIds));
      await testDb.db
        .delete(organizerMembers)
        .where(inArray(organizerMembers.organizerId, createdOrgIds));
      await testDb.db
        .delete(organizers)
        .where(inArray(organizers.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await testDb.db
        .delete(platformAdmins)
        .where(inArray(platformAdmins.userId, createdUserIds));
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
      .send({ name: `E2E ${label}`, email, password })
      .expect(201);
    const userId = (reg.body as { user: { id: string } }).user.id;
    createdUserIds.push(userId);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      userId,
      token: (login.body as { accessToken: string }).accessToken,
    };
  }

  it('completes organizer onboarding, admin approval, event publish, paid booking, webhook, wallet, and check-in', async () => {
    const suffix = randomUUID().slice(0, 8);
    const admin = await registerAndLogin('e2e-admin');
    const orgOwner = await registerAndLogin('e2e-owner');
    const attendee = await registerAndLogin('e2e-attendee');

    await testDb.db.insert(platformAdmins).values({
      userId: admin.userId,
    });

    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .send({ name: `E2E Org ${suffix}`, slug: `e2e-org-${suffix}` })
      .expect(201);
    const orgId = orgRes.body.organizer.id as string;
    createdOrgIds.push(orgId);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/organizers/${orgId}/approval`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ approvalStatus: 'approved' })
      .expect(200);

    const venueRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/venues`)
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .send({
        name: 'Indira Gandhi Arena',
        city: 'Bengaluru',
        addressLine1: 'MG Road',
        countryCode: 'IN',
      })
      .expect(201);
    const venueId = venueRes.body.venue.id as string;

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .send({
        title: `E2E Live ${suffix}`,
        slug: `e2e-live-${suffix}`,
        format: 'in_person',
        venueId,
        startsAt: '2027-10-01T12:00:00.000Z',
        endsAt: '2027-10-01T16:00:00.000Z',
      })
      .expect(201);
    const eventId = eventRes.body.event.id as string;
    createdEventIds.push(eventId);

    const tierRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .send({ name: 'GA Pass', priceInPaise: 99900, quantity: 20 })
      .expect(201);
    const tierId = tierRes.body.ticketType.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .expect(200);

    const publicList = await request(app.getHttpServer())
      .get('/api/v1/events')
      .expect(200);
    expect(
      (publicList.body.events as Array<{ id: string }>).some(
        (e) => e.id === eventId,
      ),
    ).toBe(true);

    const bookingRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendee.token}`)
      .send({
        eventId,
        items: [{ ticketTypeId: tierId, quantity: 1 }],
      })
      .expect(201);
    const bookingId = bookingRes.body.booking.id as string;

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${attendee.token}`)
      .send({ bookingId })
      .expect(201);

    const webhookEventId = `evt_e2e_${suffix}`;
    createdWebhookIds.push(webhookEventId);
    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_e2e_${suffix}`,
            order_id: orderRes.body.providerOrderId,
            amount: 99900,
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

    const walletRes = await request(app.getHttpServer())
      .get('/api/v1/tickets')
      .set('Authorization', `Bearer ${attendee.token}`)
      .expect(200);
    const myTicket = (
      walletRes.body.tickets as Array<{ qrToken: string; eventId: string }>
    ).find((t) => t.eventId === eventId);
    expect(myTicket).toBeDefined();

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/check-in`)
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .send({ qrToken: myTicket!.qrToken })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/check-in`)
      .set('Authorization', `Bearer ${orgOwner.token}`)
      .send({ qrToken: myTicket!.qrToken })
      .expect(409);

    const [soldRow] = await testDb.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, tierId));
    expect(soldRow?.quantitySold).toBe(1);
  }, 120_000);
});
