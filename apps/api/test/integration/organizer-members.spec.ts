import {
  organizerInvitations,
  organizerMembers,
  organizers,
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
import { StubEmailSender } from '../../src/notifications/stub-email.sender.js';
import {
  createIntegrationTestDb,
  resolveTestDatabaseUrl,
  type IntegrationTestDb,
} from './db-test-helper.js';

function extractToken(text: string): string {
  const match = /token=([^\s&]+)/.exec(text);
  if (!match) {
    throw new Error(`Invitation token not found: ${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe('Organizer Invitations & Membership Management (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  let emailStub: StubEmailSender;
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
    emailStub = moduleRef.get(StubEmailSender);
  });

  beforeEach(() => {
    emailStub.clear();
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await testDb.db
        .delete(organizerInvitations)
        .where(inArray(organizerInvitations.organizerId, createdOrgIds));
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
      email,
      accessToken: (login.body as { accessToken: string }).accessToken,
    };
  }

  it('invites, accepts, updates roles, enforces privilege boundaries, and removes members', async () => {
    const owner = await registerAndLogin('inv-owner');
    const invitee = await registerAndLogin('inv-staff');
    const outsider = await registerAndLogin('inv-outsider');
    emailStub.clear();

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        name: 'Team Org',
        slug: `team-org-${randomUUID().slice(0, 8)}`,
      })
      .expect(201);
    const orgId = (createRes.body as { organizer: { id: string } }).organizer
      .id;
    createdOrgIds.push(orgId);

    // Owner invites invitee as event_manager
    await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/invitations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: invitee.email, role: 'event_manager' })
      .expect(201);

    expect(emailStub.sentMessages).toHaveLength(1);
    const token = extractToken(emailStub.sentMessages[0].text ?? '');

    // Wrong user cannot accept
    await request(app.getHttpServer())
      .post('/api/v1/organizers/invitations/accept')
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({ token })
      .expect(403);

    // Invitee accepts
    const acceptRes = await request(app.getHttpServer())
      .post('/api/v1/organizers/invitations/accept')
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ token })
      .expect(200);
    expect(
      (acceptRes.body as { organizer: { role: string } }).organizer.role,
    ).toBe('event_manager');

    // List members
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/organizers/${orgId}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const members = (
      listRes.body as {
        members: Array<{ id: string; userId: string; role: string }>;
      }
    ).members;
    expect(members).toHaveLength(2);

    const ownerMember = members.find((m) => m.role === 'owner')!;
    const staffMember = members.find((m) => m.userId === invitee.userId)!;

    // Owner cannot be removed or demoted
    await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgId}/members/${ownerMember.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'staff' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/organizers/${orgId}/members/${ownerMember.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    // Owner updates invitee to staff, then removes them
    await request(app.getHttpServer())
      .patch(`/api/v1/organizers/${orgId}/members/${staffMember.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'staff' })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/organizers/${orgId}/members/${staffMember.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
  });
});
