import { users } from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { REFRESH_COOKIE_NAME } from '../../src/auth/auth.constants.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

function extractRefreshCookiePair(headers: Record<string, unknown>): string {
  const setCookie = headers['set-cookie'];
  const list = Array.isArray(setCookie)
    ? setCookie
    : typeof setCookie === 'string'
      ? [setCookie]
      : [];
  const match = list.find(
    (c): c is string =>
      typeof c === 'string' && c.startsWith(`${REFRESH_COOKIE_NAME}=`),
  );
  if (!match) {
    throw new Error('Refresh cookie not found in Set-Cookie header');
  }
  return match.split(';')[0];
}

describe('Auth Refresh & Logout (integration)', () => {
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

  it('rotates refresh token, detects reuse and revokes family, and revokes on logout', async () => {
    const suffix = randomUUID();
    const email = `refresh.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Refresh User', email, password })
      .expect(201);
    createdUserIds.push((reg.body as { user: { id: string } }).user.id);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    const firstCookie = extractRefreshCookiePair(loginRes.headers);

    // 1. Cross-origin CSRF check blocks disallowed Origin
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', firstCookie)
      .expect(403);

    // 2. Valid refresh rotates token
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(200);

    expect(
      (refreshRes.body as { accessToken: string }).accessToken,
    ).toBeDefined();
    const secondCookie = extractRefreshCookiePair(refreshRes.headers);
    expect(secondCookie).not.toBe(firstCookie);

    // 3. Reuse of firstCookie triggers 401 and revokes secondCookie's family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', secondCookie)
      .expect(401);

    // 4. Fresh login -> logout -> refresh fails
    const login2Res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const activeCookie = extractRefreshCookiePair(login2Res.headers);

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', activeCookie)
      .expect(200)
      .expect({ success: true });

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', activeCookie)
      .expect(401);
  });

  it('supports mobile header/body refresh token delivery, rotation, reuse detection, and logout without leaking token to web', async () => {
    const suffix = randomUUID();
    const email = `mobile.refresh.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Mobile Refresh User', email, password })
      .expect(201);
    createdUserIds.push((reg.body as { user: { id: string } }).user.id);

    // Web login (no mobile header) must NOT return refreshToken in JSON body
    const webLoginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    expect(
      (webLoginRes.body as { refreshToken?: string }).refreshToken,
    ).toBeUndefined();

    // Mobile login returns refreshToken in JSON body
    const mobileLoginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('x-client-platform', 'mobile')
      .send({ email, password })
      .expect(200);
    const firstMobileRefresh = (mobileLoginRes.body as { refreshToken?: string })
      .refreshToken;
    expect(typeof firstMobileRefresh).toBe('string');

    // Mobile refresh rotates token via body
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('x-client-platform', 'mobile')
      .send({ refreshToken: firstMobileRefresh })
      .expect(200);
    const secondMobileRefresh = (refreshRes.body as { refreshToken?: string })
      .refreshToken;
    expect(typeof secondMobileRefresh).toBe('string');
    expect(secondMobileRefresh).not.toBe(firstMobileRefresh);

    // Reuse of rotated mobile refresh token fails with 401 and revokes family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('x-client-platform', 'mobile')
      .send({ refreshToken: firstMobileRefresh })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('x-client-platform', 'mobile')
      .send({ refreshToken: secondMobileRefresh })
      .expect(401);

    // Fresh mobile login -> logout via body -> refresh fails
    const login2Res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('x-client-platform', 'mobile')
      .send({ email, password })
      .expect(200);
    const activeRefresh = (login2Res.body as { refreshToken: string })
      .refreshToken;

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('x-client-platform', 'mobile')
      .send({ refreshToken: activeRefresh })
      .expect(200)
      .expect({ success: true });

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('x-client-platform', 'mobile')
      .send({ refreshToken: activeRefresh })
      .expect(401);
  });
});
