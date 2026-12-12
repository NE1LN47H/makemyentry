import { organizerMembers, organizers, users } from '@makemyentry/database';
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

describe('Organizer RBAC & Cross-Organizer Isolation (integration)', () => {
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

  it('denies non-members and lower roles while allowing authorized owner/admin', async () => {
    const owner = await registerAndLogin('rbac-owner');
    const staff = await registerAndLogin('rbac-staff');
    const admin = await registerAndLogin('rbac-admin');
    const outsider = await registerAndLogin('rbac-outsider');

    const slug = `rbac-org-${randomUUID().slice(0, 8)}`;
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'RBAC Org', slug })
      .expect(201);
    const orgId = (createRes.body as { organizer: { id: string } }).organizer
      .id;
    createdOrgIds.push(orgId);

    await testDb.db.insert(organizerMembers).values([
      { organizerId: orgId, userId: staff.userId, role: 'staff' },
      { organizerId: orgId, userId: admin.userId, role: 'admin' },
    ]);

    // Outsider denied on GET & PATCH
    await request(app.getHttpServer())
      .get(`/api/v1/organizers/${orgId}`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgId}`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({ name: 'Hacked' })
      .expect(403);

    // Staff can GET, but denied on PATCH
    await request(app.getHttpServer())
      .get(`/api/v1/organizers/${orgId}`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgId}`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ name: 'Staff Edit' })
      .expect(403);

    // Admin can PATCH
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'Updated By Admin' })
      .expect(200);
    expect(
      (patchRes.body as { organizer: { name: string } }).organizer.name,
    ).toBe('Updated By Admin');
  });
});
