import {
  events,
  organizerMembers,
  organizers,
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
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Ticket Types CRUD (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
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
  });

  afterAll(async () => {
    if (createdEventIds.length > 0) {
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

  it('creates free and paid ticket types, validates windows/limits, and protects sold/reserved inventory', async () => {
    const suffix = randomUUID();
    const email = `tt.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'TT Host', email, password })
      .expect(201);
    createdUserIds.push((reg.body as { user: { id: string } }).user.id);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const token = (login.body as { accessToken: string }).accessToken;

    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'TT Org', slug: `tt-org-${suffix.slice(0, 8)}` })
      .expect(201);
    const orgId = (orgRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgId);

    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Online Workshop',
        slug: `workshop-${suffix.slice(0, 8)}`,
        format: 'online',
        startsAt: '2027-05-01T10:00:00.000Z',
        endsAt: '2027-05-01T13:00:00.000Z',
      })
      .expect(201);
    const eventId = (eventRes.body as { event: { id: string } }).event.id;
    createdEventIds.push(eventId);

    // Invalid min/max rejected
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Bad Limits',
        priceInPaise: 10000,
        quantity: 10,
        minPerOrder: 5,
        maxPerOrder: 2,
      })
      .expect(400);

    // Invalid sales window rejected
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Bad Window',
        priceInPaise: 10000,
        quantity: 10,
        salesStartAt: '2027-04-10T10:00:00.000Z',
        salesEndAt: '2027-04-09T10:00:00.000Z',
      })
      .expect(400);

    // Free ticket type
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Free Pass', priceInPaise: 0, quantity: 50 })
      .expect(201);

    // Paid ticket type
    const paidRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/ticket-types`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Early Bird', priceInPaise: 49900, quantity: 20 })
      .expect(201);
    const paidId = (
      paidRes.body as { ticketType: { id: string; available: number } }
    ).ticketType.id;
    expect(
      (paidRes.body as { ticketType: { available: number } }).ticketType
        .available,
    ).toBe(20);

    // Simulate sold/reserved inventory and verify quantity lower bound
    await testDb.db
      .update(ticketTypes)
      .set({ quantitySold: 5, quantityReserved: 3 })
      .where(eq(ticketTypes.id, paidId));

    await request(app.getHttpServer())
      .patch(
        `/api/v1/organizers/${orgId}/events/${eventId}/ticket-types/${paidId}`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ quantity: 7 })
      .expect(409);

    await request(app.getHttpServer())
      .patch(
        `/api/v1/organizers/${orgId}/events/${eventId}/ticket-types/${paidId}`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ quantity: 8, status: 'paused' })
      .expect(200);
  });
});
