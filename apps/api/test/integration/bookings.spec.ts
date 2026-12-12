import {
  bookingItems,
  bookings,
  events,
  organizerMembers,
  organizers,
  tickets,
  ticketTypes,
  users,
} from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { BookingExpiryService } from '../../src/bookings/booking-expiry.service.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Bookings Lifecycle, Free Path, IDOR & Expiry (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  let expiryService: BookingExpiryService;
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL ??= resolveTestDatabaseUrl();
    process.env.JWT_ACCESS_SECRET ??=
      'test-only-jwt-access-secret-minimum-32-chars';
    testDb = createIntegrationTestDb();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    expiryService = moduleRef.get(BookingExpiryService);
  });

  afterAll(async () => {
    if (createdEventIds.length > 0) {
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
        .delete(organizerMembers)
        .where(inArray(organizerMembers.organizerId, createdOrgIds));
      await testDb.db
        .delete(organizers)
        .where(inArray(organizers.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await testDb.db
        .delete(users)
        .where(inArray(users.id, createdUserIds));
    }
    await app.close();
    await testDb.close();
  });

  async function registerAndLogin(label: string) {
    const suffix = randomUUID();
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

  it('creates paid & free bookings, prevents IDOR, and releases expired reservations idempotently', async () => {
    const host = await registerAndLogin('bk-host');
    const attendeeA = await registerAndLogin('bk-a');
    const attendeeB = await registerAndLogin('bk-b');

    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${host.accessToken}`)
      .send({
        name: 'Booking Org',
        slug: `bk-org-${randomUUID().slice(0, 8)}`,
      })
      .expect(201);
    const orgId = (orgRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgId);

    await testDb.db
      .update(organizers)
      .set({ approvalStatus: 'approved' })
      .where(eq(organizers.id, orgId));

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${host.accessToken}`)
      .send({
        title: 'Booking Test Event',
        slug: `bk-evt-${randomUUID().slice(0, 8)}`,
        format: 'online',
        startsAt: '2027-08-01T10:00:00.000Z',
        endsAt: '2027-08-01T14:00:00.000Z',
      })
      .expect(201);
    const eventId = (eventRes.body as { event: { id: string } }).event.id;
    createdEventIds.push(eventId);

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${host.accessToken}`)
      .expect(200);

    const freeTtRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${host.accessToken}`)
      .send({ name: 'Free RSVP', priceInPaise: 0, quantity: 10 })
      .expect(201);
    const freeTtId = (freeTtRes.body as { ticketType: { id: string } })
      .ticketType.id;

    const paidTtRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${host.accessToken}`)
      .send({ name: 'Standard', priceInPaise: 50000, quantity: 10 })
      .expect(201);
    const paidTtId = (paidTtRes.body as { ticketType: { id: string } })
      .ticketType.id;

    // 1. Free booking auto-confirms
    const freeBkRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendeeA.accessToken}`)
      .send({ eventId, items: [{ ticketTypeId: freeTtId, quantity: 2 }] })
      .expect(201);

    expect(
      (freeBkRes.body as { booking: { status: string; totalInPaise: number } })
        .booking.status,
    ).toBe('confirmed');
    expect(
      (freeBkRes.body as { booking: { totalInPaise: number } }).booking
        .totalInPaise,
    ).toBe(0);

    const [freeTtRow] = await testDb.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, freeTtId));
    expect(freeTtRow.quantitySold).toBe(2);
    expect(freeTtRow.quantityReserved).toBe(0);

    // 2. Paid booking creates pending reservation
    const paidBkRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${attendeeA.accessToken}`)
      .send({ eventId, items: [{ ticketTypeId: paidTtId, quantity: 3 }] })
      .expect(201);

    const paidBk = (
      paidBkRes.body as {
        booking: { id: string; status: string; totalInPaise: number };
      }
    ).booking;
    expect(paidBk.status).toBe('pending');
    expect(paidBk.totalInPaise).toBe(150000);

    // 3. Cross-user IDOR denied
    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${paidBk.id}`)
      .set('Authorization', `Bearer ${attendeeB.accessToken}`)
      .expect(404);

    // 4. Expiry releases inventory exactly once
    await testDb.db
      .update(bookings)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(bookings.id, paidBk.id));

    const firstRelease = await expiryService.releaseExpiredBooking(paidBk.id);
    const secondRelease = await expiryService.releaseExpiredBooking(paidBk.id);
    expect(firstRelease).toBe(true);
    expect(secondRelease).toBe(false);

    const [paidTtRow] = await testDb.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, paidTtId));
    expect(paidTtRow.quantityReserved).toBe(0);
  });
});
