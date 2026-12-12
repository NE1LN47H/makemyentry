import { organizerMembers, organizers, users } from '@makemyentry/database';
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

describe('Organizers Create & List (integration)', () => {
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

  it('creates an organizer atomically with owner membership and scopes GET /organizers', async () => {
    const userA = await registerAndLogin('org-a');
    const userB = await registerAndLogin('org-b');
    const slug = `sunburn-${randomUUID().slice(0, 8)}`;

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        name: 'Sunburn Events',
        slug,
        description: 'Live music & festivals',
      })
      .expect(201);

    const org = (
      createRes.body as {
        organizer: { id: string; role: string; approvalStatus: string };
      }
    ).organizer;
    createdOrgIds.push(org.id);

    expect(org.role).toBe('owner');
    expect(org.approvalStatus).toBe('pending');

    const [membership] = await testDb.db
      .select()
      .from(organizerMembers)
      .where(eq(organizerMembers.organizerId, org.id));
    expect(membership.userId).toBe(userA.userId);
    expect(membership.role).toBe('owner');

    // Duplicate slug rejected with 409
    await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ name: 'Duplicate Slug', slug })
      .expect(409);

    // User A sees the organizer; User B does not
    const listA = await request(app.getHttpServer())
      .get('/api/v1/organizers')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(
      (listA.body as { organizers: Array<{ id: string }> }).organizers.map(
        (o) => o.id,
      ),
    ).toContain(org.id);

    const listB = await request(app.getHttpServer())
      .get('/api/v1/organizers')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(200);
    expect(
      (listB.body as { organizers: Array<{ id: string }> }).organizers,
    ).toHaveLength(0);
  });
});
