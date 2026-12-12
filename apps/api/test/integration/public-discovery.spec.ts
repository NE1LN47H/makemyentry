import {
  events,
  organizerMembers,
  organizers,
  ticketTypes,
  users,
  venues,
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

describe('Public Event Discovery & Private Event Access (integration)', () => {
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
        .delete(users)
        .where(inArray(users.id, createdUserIds));
    }
    await app.close();
    await testDb.close();
  });

  it('lists only published public events and enforces access code on private events', async () => {
    const suffix = randomUUID();
    const email = `disc.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Disc Host', email, password })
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
      .send({ name: 'Disc Org', slug: `disc-org-${suffix.slice(0, 8)}` })
      .expect(201);
    const orgId = (orgRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgId);

    await testDb.db
      .update(organizers)
      .set({ approvalStatus: 'approved' })
      .where(eq(organizers.id, orgId));

    const venueRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/venues`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Indie Hall', city: 'Pune' })
      .expect(201);
    const venueId = (venueRes.body as { venue: { id: string } }).venue.id;

    const startsAt = '2027-06-15T14:00:00.000Z';
    const endsAt = '2027-06-15T18:00:00.000Z';

    // 1. Draft event
    const draftRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: `Draft Hidden ${suffix}`,
        slug: `draft-${suffix.slice(0, 8)}`,
        venueId,
        startsAt,
        endsAt,
      })
      .expect(201);
    const draftId = (draftRes.body as { event: { id: string } }).event.id;

    // 2. Published public event with ticket type
    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: `Pune Jazz Night ${suffix}`,
        slug: `jazz-${suffix.slice(0, 8)}`,
        venueId,
        visibility: 'public',
        startsAt,
        endsAt,
      })
      .expect(201);
    const pubId = (pubRes.body as { event: { id: string } }).event.id;

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${pubId}/ticket-types`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'GA Pass', priceInPaise: 79900, quantity: 30 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${pubId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // 3. Published private event with access code
    const privRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: `Secret Meetup ${suffix}`,
        slug: `secret-${suffix.slice(0, 8)}`,
        format: 'online',
        visibility: 'private',
        accessCode: 'VIP2027',
        startsAt,
        endsAt,
      })
      .expect(201);
    const privId = (privRes.body as { event: { id: string } }).event.id;
    createdEventIds.push(draftId, pubId, privId);

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${privId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // Discovery list returns only public published event
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/events?city=Pune&q=${encodeURIComponent(suffix)}`)
      .expect(200);

    const listBody = listRes.body as {
      events: Array<{
        id: string;
        minPriceInPaise: number;
        totalAvailable: number;
      }>;
    };
    expect(listBody.events).toHaveLength(1);
    expect(listBody.events[0].id).toBe(pubId);
    expect(listBody.events[0].minPriceInPaise).toBe(79900);
    expect(listBody.events[0].totalAvailable).toBe(30);

    // Draft event returns 404
    await request(app.getHttpServer())
      .get(`/api/v1/events/${draftId}`)
      .expect(404);

    // Private event requires valid access code
    await request(app.getHttpServer())
      .get(`/api/v1/events/${privId}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/events/${privId}`)
      .set('x-event-access-code', 'WRONG')
      .expect(403);

    const privDetail = await request(app.getHttpServer())
      .get(`/api/v1/events/${privId}`)
      .set('x-event-access-code', 'VIP2027')
      .expect(200);
    expect(
      (privDetail.body as { event: { id: string; accessCodeHash?: string } })
        .event.id,
    ).toBe(privId);
    expect(
      (privDetail.body as { event: { accessCodeHash?: string } }).event
        .accessCodeHash,
    ).toBeUndefined();
  });
});
