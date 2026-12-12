import { refreshSessions, users } from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import {
  hashOpaqueToken,
  REFRESH_COOKIE_NAME,
} from '../../src/auth/auth.constants.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Auth Login (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  let jwtService: JwtService;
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
    jwtService = moduleRef.get(JwtService);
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

  it('logs in with valid credentials, issues JWT + HttpOnly refresh cookie, and stores only token hash', async () => {
    const suffix = randomUUID();
    const email = `login.${suffix}@example.com`;
    const password = 'StrongPassword!123';

    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Login User', email, password })
      .expect(201);

    const userId = (regRes.body as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: email.toUpperCase(), password })
      .expect(200);

    const body = loginRes.body as {
      accessToken: string;
      user: { id: string; email: string; passwordHash?: string };
    };

    expect(body.accessToken).toBeDefined();
    expect(body.user.id).toBe(userId);
    expect(body.user.passwordHash).toBeUndefined();

    const decoded = await jwtService.verifyAsync<{
      sub: string;
      type: string;
    }>(body.accessToken);
    expect(decoded.sub).toBe(userId);
    expect(decoded.type).toBe('access');

    const setCookieHeader = loginRes.headers['set-cookie'];
    const cookies = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : setCookieHeader
        ? [setCookieHeader]
        : [];
    const refreshCookie = cookies.find((c) =>
      c.startsWith(`${REFRESH_COOKIE_NAME}=`),
    );
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Lax');

    const rawToken = refreshCookie!
      .split(';')[0]
      .slice(`${REFRESH_COOKIE_NAME}=`.length);
    const expectedHash = hashOpaqueToken(decodeURIComponent(rawToken));

    const [session] = await testDb.db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.userId, userId));

    expect(session).toBeDefined();
    expect(session.tokenHash).toBe(expectedHash);
    expect(session.tokenHash).not.toBe(rawToken);
  });

  it('rejects wrong password and unknown email with identical 401 response', async () => {
    const suffix = randomUUID();
    const email = `invalid.${suffix}@example.com`;

    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Invalid Test', email, password: 'CorrectPassword!123' })
      .expect(201);

    createdUserIds.push((regRes.body as { user: { id: string } }).user.id);

    const wrongPassRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPassword!123' })
      .expect(401);

    const unknownEmailRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: `nobody.${suffix}@example.com`, password: 'AnyPassword!123' })
      .expect(401);

    expect((wrongPassRes.body as { message: string }).message).toBe(
      'Invalid email or password',
    );
    expect((unknownEmailRes.body as { message: string }).message).toBe(
      'Invalid email or password',
    );
  });
});
