import {
  events,
  organizerMembers,
  organizers,
  users,
  venues,
} from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray } from 'drizzle-orm';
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

describe('Organizer Events CRUD (integration)', () => {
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

  it('creates draft events with valid schedule/timezone/venue and blocks cross-organizer venue IDOR', async () => {
    const ownerA = await registerAndLogin('evt-a');
    const ownerB = await registerAndLogin('evt-b');

    const orgARes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Evt Org A', slug: `evt-a-${randomUUID().slice(0, 8)}` })
      .expect(201);
    const orgAId = (orgARes.body as { organizer: { id: string } }).organizer.id;

    const orgBRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ name: 'Evt Org B', slug: `evt-b-${randomUUID().slice(0, 8)}` })
      .expect(201);
    const orgBId = (orgBRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgAId, orgBId);

    const venueARes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgAId}/venues`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Mumbai Dome', city: 'Mumbai' })
      .expect(201);
    const venueAId = (venueARes.body as { venue: { id: string } }).venue.id;

    const startsAt = '2027-03-15T14:00:00.000Z';
    const endsAt = '2027-03-15T18:00:00.000Z';

    // Invalid timezone rejected
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgAId}/events`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        title: 'Bad TZ',
        slug: 'bad-tz',
        startsAt,
        endsAt,
        timezone: 'Mars/Olympus',
      })
      .expect(400);

    // Invalid schedule rejected
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgAId}/events`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        title: 'Bad Dates',
        slug: 'bad-dates',
        startsAt: endsAt,
        endsAt: startsAt,
      })
      .expect(400);

    // Cross-organizer venue IDOR rejected
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgBId}/events`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({
        title: 'Stolen Venue',
        slug: 'stolen-venue',
        venueId: venueAId,
        startsAt,
        endsAt,
      })
      .expect(400);

    // Valid draft event created
    const slug = `tech-conf-${randomUUID().slice(0, 8)}`;
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgAId}/events`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        title: 'India Tech Conf',
        slug,
        venueId: venueAId,
        startsAt,
        endsAt,
        timezone: 'Asia/Kolkata',
      })
      .expect(201);

    const created = (
      createRes.body as {
        event: { id: string; status: string; timezone: string };
      }
    ).event;
    expect(created.status).toBe('draft');
    expect(created.timezone).toBe('Asia/Kolkata');

    // Duplicate slug rejected with 409
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgAId}/events`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        title: 'Duplicate Slug',
        slug,
        startsAt,
        endsAt,
      })
      .expect(409);

    // Update event title
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgAId}/events/${created.id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ title: 'India Tech Conf 2027' })
      .expect(200);
    expect((patchRes.body as { event: { title: string } }).event.title).toBe(
      'India Tech Conf 2027',
    );
  });
});
