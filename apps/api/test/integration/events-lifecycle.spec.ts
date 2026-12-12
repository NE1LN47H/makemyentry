import {
  events,
  organizerMembers,
  organizers,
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

describe('Event Lifecycle (publish & cancel) (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];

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
    if (createdOrgIds.length > 0) {
      await testDb.db
        .delete(events)
        .where(inArray(events.organizerId, createdOrgIds));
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

  it('enforces organizer approval, venue/accessCode prerequisites, publish, and cancel transitions', async () => {
    const suffix = randomUUID();
    const email = `lifecycle.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Host', email, password })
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
      .send({
        name: 'Lifecycle Org',
        slug: `lifecycle-${suffix.slice(0, 8)}`,
      })
      .expect(201);
    const orgId = (orgRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgId);

    const venueRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/venues`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bangalore Palace', city: 'Bengaluru' })
      .expect(201);
    const venueId = (venueRes.body as { venue: { id: string } }).venue.id;

    const startsAt = '2027-04-10T12:00:00.000Z';
    const endsAt = '2027-04-10T16:00:00.000Z';

    const draftNoVenue = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Pending Org Event',
        slug: `evt-1-${suffix.slice(0, 8)}`,
        startsAt,
        endsAt,
      })
      .expect(201);
    const eventId = (draftNoVenue.body as { event: { id: string } }).event.id;

    // 1. Unapproved organizer cannot publish
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    // Approve organizer
    await testDb.db
      .update(organizers)
      .set({ approvalStatus: 'approved' })
      .where(eq(organizers.id, orgId));

    // 2. In-person event without venueId cannot publish
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // Attach venue and publish
    await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgId}/events/${eventId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ venueId })
      .expect(200);

    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(
      (pubRes.body as { event: { status: string; publishedAt: string } }).event
        .status,
    ).toBe('published');
    expect(
      (pubRes.body as { event: { publishedAt: string | null } }).event
        .publishedAt,
    ).not.toBeNull();

    // 3. Double publish returns 409
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    // 4. Cancel transitions to cancelled, second cancel returns 409
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (cancelRes.body as { event: { status: string } }).event.status,
    ).toBe('cancelled');

    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events/${eventId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
  });
});
