import {
  organizerMembers,
  organizers,
  platformAdmins,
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
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Platform Admin Authorization (integration)', () => {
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
        .delete(platformAdmins)
        .where(inArray(platformAdmins.userId, createdUserIds));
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

  it('separates platform-admin access from organizer roles and approves organizers', async () => {
    const orgOwner = await registerAndLogin('admin-test-owner');
    const platformAdmin = await registerAndLogin('platform-admin');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${orgOwner.accessToken}`)
      .send({
        name: 'Pending Org',
        slug: `pending-org-${randomUUID().slice(0, 8)}`,
      })
      .expect(201);
    const orgId = (createRes.body as { organizer: { id: string } }).organizer
      .id;
    createdOrgIds.push(orgId);

    // Organizer owner is denied platform-admin access
    await request(app.getHttpServer())
      .get('/api/v1/admin/organizers')
      .set('Authorization', `Bearer ${orgOwner.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/organizers/${orgId}/approval`)
      .set('Authorization', `Bearer ${orgOwner.accessToken}`)
      .send({ approvalStatus: 'approved' })
      .expect(403);

    // Grant platform admin
    await testDb.db
      .insert(platformAdmins)
      .values({ userId: platformAdmin.userId, isActive: true });

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/admin/organizers?status=pending')
      .set('Authorization', `Bearer ${platformAdmin.accessToken}`)
      .expect(200);
    expect(
      (listRes.body as { organizers: Array<{ id: string }> }).organizers.map(
        (o) => o.id,
      ),
    ).toContain(orgId);

    const approveRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/organizers/${orgId}/approval`)
      .set('Authorization', `Bearer ${platformAdmin.accessToken}`)
      .send({ approvalStatus: 'approved' })
      .expect(200);

    expect(
      (approveRes.body as { organizer: { approvalStatus: string } }).organizer
        .approvalStatus,
    ).toBe('approved');
  });
});
