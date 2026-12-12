import { users } from '@makemyentry/database';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { REFRESH_COOKIE_NAME } from '../../src/auth/auth.constants.js';
import { StubEmailSender } from '../../src/notifications/stub-email.sender.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

function extractTokenFromText(text: string): string {
  const match = /token=([^\s&]+)/.exec(text);
  if (!match) {
    throw new Error(`Token not found in email text: ${text}`);
  }
  return decodeURIComponent(match[1]);
}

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
    throw new Error('Refresh cookie not found');
  }
  return match.split(';')[0];
}

describe('Auth Email Verification & Password Reset (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  let emailStub: StubEmailSender;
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
    emailStub = moduleRef.get(StubEmailSender);
  });

  beforeEach(() => {
    emailStub.clear();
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

  it('verifies email once and rejects reused verification tokens', async () => {
    const suffix = randomUUID();
    const email = `verify.${suffix}@example.com`;

    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Verify User', email, password: 'StrongPassword!123' })
      .expect(201);
    const userId = (regRes.body as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    expect(emailStub.sentMessages).toHaveLength(1);
    const token = extractTokenFromText(emailStub.sentMessages[0].text ?? '');

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200)
      .expect({ success: true });

    const [dbUser] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.id, userId));
    expect(dbUser.emailVerifiedAt).not.toBeNull();

    // Reusing token fails
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(400);
  });

  it('handles forgot-password without enumeration and revokes sessions on password reset', async () => {
    const suffix = randomUUID();
    const email = `reset.${suffix}@example.com`;
    const oldPassword = 'OldPassword!123';
    const newPassword = 'NewPassword!456';

    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Reset User', email, password: oldPassword })
      .expect(201);
    createdUserIds.push((regRes.body as { user: { id: string } }).user.id);
    emailStub.clear();

    // Unknown email returns 200 without sending email
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: `unknown.${suffix}@example.com` })
      .expect(200)
      .expect({ success: true });
    expect(emailStub.sentMessages).toHaveLength(0);

    // Log in to create an active refresh session
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword })
      .expect(200);
    const refreshCookie = extractRefreshCookiePair(loginRes.headers);

    // Request password reset
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200)
      .expect({ success: true });
    expect(emailStub.sentMessages).toHaveLength(1);
    const resetToken = extractTokenFromText(
      emailStub.sentMessages[0].text ?? '',
    );

    // Reset password
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword })
      .expect(200)
      .expect({ success: true });

    // Reusing reset token fails
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: 'AnotherPassword!789' })
      .expect(400);

    // Existing refresh session is revoked
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie)
      .expect(401);

    // Old password fails, new password succeeds
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: newPassword })
      .expect(200);
  });
});
