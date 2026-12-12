import { users } from '@makemyentry/database';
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

describe('Auth Registration (integration)', () => {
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

  it('registers a new user, normalizes email, and hashes password with argon2id', async () => {
    const suffix = randomUUID();
    const mixedEmail = `  Alice.${suffix}@Example.COM `;

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: '  Alice Smith  ',
        email: mixedEmail,
        password: 'StrongPassword!123',
      })
      .expect(201);

    const body = res.body as {
      user: {
        id: string;
        name: string;
        email: string;
        passwordHash?: string;
      };
    };

    expect(body.user.id).toBeDefined();
    createdUserIds.push(body.user.id);

    expect(body.user.name).toBe('Alice Smith');
    expect(body.user.email).toBe(`alice.${suffix}@example.com`);
    expect(body.user.passwordHash).toBeUndefined();

    const [dbUser] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.id, body.user.id));

    expect(dbUser.passwordHash?.startsWith('$argon2id$')).toBe(true);
  });

  it('rejects duplicate email regardless of casing with 409', async () => {
    const suffix = randomUUID();
    const first = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Bob',
        email: `bob.${suffix}@example.com`,
        password: 'StrongPassword!123',
      })
      .expect(201);

    createdUserIds.push((first.body as { user: { id: string } }).user.id);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Bob Two',
        email: `BOB.${suffix}@EXAMPLE.COM`,
        password: 'StrongPassword!123',
      })
      .expect(409);
  });

  it('rejects invalid email or short password with 400', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Bad',
        email: 'not-an-email',
        password: 'short',
      })
      .expect(400);
  });
});
