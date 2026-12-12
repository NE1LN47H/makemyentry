import { users } from '@makemyentry/database';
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

describe('Users Me & JwtAuthGuard (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  const createdUserIds: string[] = [];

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
    if (createdUserIds.length > 0) {
      await testDb.db
        .delete(users)
        .where(inArray(users.id, createdUserIds));
    }
    await app.close();
    await testDb.close();
  });

  it('rejects unauthenticated and invalid-token requests with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);
  });

  it('returns and updates authenticated user profile while rejecting immutable fields', async () => {
    const suffix = randomUUID();
    const email = `profile.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Original Name', email, password })
      .expect(201);
    const userId = (regRes.body as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const accessToken = (loginRes.body as { accessToken: string }).accessToken;

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(
      (meRes.body as { user: { id: string; name: string; passwordHash?: string } })
        .user,
    ).toEqual(
      expect.objectContaining({
        id: userId,
        name: 'Original Name',
        email,
      }),
    );
    expect(
      (meRes.body as { user: { passwordHash?: string } }).user.passwordHash,
    ).toBeUndefined();

    // Update name & imageUrl
    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Updated Name',
        imageUrl: 'https://example.com/avatar.png',
      })
      .expect(200);

    expect((patchRes.body as { user: { name: string } }).user.name).toBe(
      'Updated Name',
    );

    // Reject immutable/unknown properties
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ emailVerifiedAt: new Date().toISOString() })
      .expect(400);
  });
});
