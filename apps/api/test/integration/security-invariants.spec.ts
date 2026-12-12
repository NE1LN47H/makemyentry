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
import { inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { StubEmailSender } from '../../src/notifications/stub-email.sender.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Security, Rate Limiting & Transactional Email Invariants (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  let stubEmailSender: StubEmailSender;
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

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
    stubEmailSender = moduleRef.get(StubEmailSender);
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
      await testDb.db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await app?.close();
    await testDb?.close();
  });

  it('dispatches confirmation email, validates coverImageUrl, blocks evil Origin, and enforces login rate limit', async () => {
    const suffix = randomUUID().slice(0, 8);
    const email = `sec.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Sec User', email, password })
      .expect(201);
    const userId = (reg.body as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const token = (login.body as { accessToken: string }).accessToken;

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Sec Org ${suffix}`,
        slug: `sec-org-${suffix}`,
        approvalStatus: 'approved',
        createdBy: userId,
      })
      .returning();
    createdOrgIds.push(org!.id);

    await testDb.db.insert(organizerMembers).values({
      organizerId: org!.id,
      userId,
      role: 'owner',
    });

    // Reject dangerous coverImageUrl scheme
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${org!.id}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Bad Cover Event',
        slug: `bad-cover-${suffix}`,
        coverImageUrl: 'javascript:alert(1)',
        startsAt: '2027-09-01T10:00:00.000Z',
        endsAt: '2027-09-01T14:00:00.000Z',
      })
      .expect(400);

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org!.id,
        title: `Sec Event ${suffix}`,
        slug: `sec-event-${suffix}`,
        status: 'published',
        visibility: 'public',
        timezone: 'Asia/Kolkata',
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 90_000_000),
        createdBy: userId,
      })
      .returning();
    createdEventIds.push(event!.id);

    const [tier] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event!.id,
        name: 'Free Pass',
        priceInPaise: 0,
        quantity: 5,
      })
      .returning();

    stubEmailSender.clear();

    const bookingRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: event!.id,
        items: [{ ticketTypeId: tier!.id, quantity: 1 }],
      })
      .expect(201);

    const ref = bookingRes.body.booking.bookingReference as string;
    const emails = stubEmailSender.sentMessages.filter((m) => m.to === email);
    expect(emails.some((m) => m.subject.includes(ref))).toBe(true);

    // Disallowed Origin on refresh -> 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .expect(403);

    // Rate limit on login (limit 20/min) -> eventually returns 429
    let got429 = false;
    for (let i = 0; i < 25; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPassword!123' });
      if (res.status === 429) {
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  }, 120_000);
});
