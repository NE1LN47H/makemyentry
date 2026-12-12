import {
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

describe('Organizer Venues CRUD (integration)', () => {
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

  it('supports organizer-scoped venue CRUD and blocks cross-organizer access', async () => {
    const ownerA = await registerAndLogin('venue-a');
    const ownerB = await registerAndLogin('venue-b');

    const orgARes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        name: 'Org A',
        slug: `org-a-${randomUUID().slice(0, 8)}`,
      })
      .expect(201);
    const orgAId = (orgARes.body as { organizer: { id: string } }).organizer.id;

    const orgBRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({
        name: 'Org B',
        slug: `org-b-${randomUUID().slice(0, 8)}`,
      })
      .expect(201);
    const orgBId = (orgBRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgAId, orgBId);

    // Org A creates a venue
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgAId}/venues`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        name: 'Jawaharlal Nehru Stadium',
        addressLine1: 'Bhishma Pitamah Marg',
        city: 'New Delhi',
        state: 'Delhi',
        postalCode: '110003',
        countryCode: 'in',
      })
      .expect(201);

    const venue = (
      createRes.body as { venue: { id: string; countryCode: string } }
    ).venue;
    expect(venue.countryCode).toBe('IN');

    // Org A lists and updates venue
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/organizers/${orgAId}/venues`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(
      (listRes.body as { venues: Array<{ id: string }> }).venues,
    ).toHaveLength(1);

    await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgAId}/venues/${venue.id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ city: 'New Delhi NCR' })
      .expect(200);

    // Org B cannot access Org A's route or Org A's venue via Org B's route
    await request(app.getHttpServer())
      .get(`/api/v1/organizers/${orgAId}/venues/${venue.id}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/organizers/${orgBId}/venues/${venue.id}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(404);
  });
});
