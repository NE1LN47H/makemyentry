import {
  events,
  organizerMembers,
  organizers,
  ticketTypes,
  users,
  waitlistEntries,
} from '@makemyentry/database';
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

interface WaitlistEntryPayload {
  id: string;
  event?: { id: string; title: string; slug: string; startsAt: string };
  ticketType?: { id: string; name: string; priceInPaise: number };
  eventId?: string;
  ticketTypeId?: string;
  quantity: number;
  status: string;
  queuePosition: number | null;
  offerExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

describe('WaitlistModule join, leave, status & concurrency (integration)', () => {
  let app: INestApplication<App>;
  let testDb: IntegrationTestDb;
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];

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
    if (createdEventIds.length > 0) {
      await testDb.db
        .delete(waitlistEntries)
        .where(inArray(waitlistEntries.eventId, createdEventIds));
      await testDb.db
        .delete(ticketTypes)
        .where(inArray(ticketTypes.eventId, createdEventIds));
      await testDb.db
        .delete(events)
        .where(inArray(events.id, createdEventIds));
    }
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
    if (app) {
      await app.close();
    }
    if (testDb) {
      await testDb.close();
    }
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

  async function createApprovedOrg(hostToken: string, label: string) {
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizers')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        name: `WL Org ${label}`,
        slug: `wl-org-${label}-${randomUUID().slice(0, 8)}`,
      })
      .expect(201);
    const orgId = (orgRes.body as { organizer: { id: string } }).organizer.id;
    createdOrgIds.push(orgId);

    await testDb.db
      .update(organizers)
      .set({ approvalStatus: 'approved' })
      .where(eq(organizers.id, orgId));

    return orgId;
  }

  async function createEvent(
    hostToken: string,
    orgId: string,
    overrides: Record<string, unknown> = {},
    publish = true,
  ) {
    const eventRes = await request(app.getHttpServer())
      .post(`/api/v1/organizers/${orgId}/events`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        title: `WL Event ${randomUUID().slice(0, 6)}`,
        slug: `wl-evt-${randomUUID().slice(0, 8)}`,
        format: 'online',
        startsAt: '2027-09-01T10:00:00.000Z',
        endsAt: '2027-09-01T14:00:00.000Z',
        ...overrides,
      })
      .expect(201);
    const eventId = (eventRes.body as { event: { id: string } }).event.id;
    createdEventIds.push(eventId);

    if (publish) {
      await request(app.getHttpServer())
        .post(`/api/v1/organizers/${orgId}/events/${eventId}/publish`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(200);
    }

    return eventId;
  }

  async function createTicketType(
    eventId: string,
    overrides: Partial<typeof ticketTypes.$inferInsert> = {},
  ) {
    const [tt] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId,
        name: `Tier ${randomUUID().slice(0, 6)}`,
        priceInPaise: 50000,
        quantity: 10,
        quantitySold: 10,
        quantityReserved: 0,
        minPerOrder: 1,
        maxPerOrder: 4,
        status: 'active',
        ...overrides,
      })
      .returning();
    return tt;
  }

  it('rejects unauthenticated requests on all waitlist endpoints with 401', async () => {
    const fakeId = randomUUID();
    await request(app.getHttpServer())
      .post(`/api/v1/events/${fakeId}/ticket-types/${fakeId}/waitlist`)
      .send({ quantity: 1 })
      .expect(401);

    await request(app.getHttpServer())
      .delete(`/api/v1/events/${fakeId}/ticket-types/${fakeId}/waitlist`)
      .expect(401);

    await request(app.getHttpServer()).get('/api/v1/waitlist/me').expect(401);
  });

  it('enforces join validation, event/sales windows, capacity, and private access codes', async () => {
    const host = await registerAndLogin('wl-rules-host');
    const attendee = await registerAndLogin('wl-rules-att');
    const orgId = await createApprovedOrg(host.accessToken, 'rules');

    const publicEventId = await createEvent(host.accessToken, orgId);
    const otherEventId = await createEvent(host.accessToken, orgId);
    const draftEventId = await createEvent(host.accessToken, orgId, {}, false);
    const startedEventId = await createEvent(host.accessToken, orgId, {
      startsAt: '2025-01-01T10:00:00.000Z',
      endsAt: '2025-01-01T14:00:00.000Z',
    });
    const privateEventId = await createEvent(host.accessToken, orgId, {
      visibility: 'private',
      accessCode: 'PRIVATE-PASS-99',
    });

    const soldOutTt = await createTicketType(publicEventId, {
      minPerOrder: 2,
      maxPerOrder: 3,
      quantity: 5,
      quantitySold: 5,
    });
    const availableTt = await createTicketType(publicEventId, {
      quantity: 5,
      quantitySold: 4,
      status: 'active',
    });
    const soldOutFlagWithCapTt = await createTicketType(publicEventId, {
      quantity: 5,
      quantitySold: 3,
      status: 'sold_out',
    });
    const pausedTt = await createTicketType(publicEventId, {
      status: 'paused',
    });
    const preSaleTt = await createTicketType(publicEventId, {
      salesStartAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    const endedSaleTt = await createTicketType(publicEventId, {
      salesEndAt: new Date(Date.now() - 60_000),
    });
    const otherEventTt = await createTicketType(otherEventId);
    const draftEventTt = await createTicketType(draftEventId);
    const startedEventTt = await createTicketType(startedEventId);
    const privateSoldOutTt = await createTicketType(privateEventId, {
      status: 'sold_out',
    });

    const auth = `Bearer ${attendee.accessToken}`;

    // Invalid UUIDs
    await request(app.getHttpServer())
      .post(`/api/v1/events/not-a-uuid/ticket-types/${soldOutTt.id}/waitlist`)
      .set('Authorization', auth)
      .send({ quantity: 2 })
      .expect(400);

    // Invalid quantity & extra userId field rejected by ValidationPipe
    for (const body of [
      { quantity: 0 },
      { quantity: -1 },
      { quantity: 2.5 },
      { quantity: 2, userId: randomUUID() },
    ]) {
      await request(app.getHttpServer())
        .post(
          `/api/v1/events/${publicEventId}/ticket-types/${soldOutTt.id}/waitlist`,
        )
        .set('Authorization', auth)
        .send(body)
        .expect(400);
    }

    // minPerOrder / maxPerOrder
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${soldOutTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(400);

    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${soldOutTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 4 })
      .expect(400);

    // Still has available capacity (409)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${availableTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(409);

    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${soldOutFlagWithCapTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(409);

    // Paused ticket type (409)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${pausedTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(409);

    // Sales not started / ended (400)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${preSaleTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(400);

    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${endedSaleTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(400);

    // Ticket type mismatch (404)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${publicEventId}/ticket-types/${otherEventTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(404);

    // Unpublished event (404)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${draftEventId}/ticket-types/${draftEventTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(404);

    // Started event (400)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${startedEventId}/ticket-types/${startedEventTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(400);

    // Private event access code checks (403 without/wrong, 201 with valid)
    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${privateEventId}/ticket-types/${privateSoldOutTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .send({ quantity: 1 })
      .expect(403);

    await request(app.getHttpServer())
      .post(
        `/api/v1/events/${privateEventId}/ticket-types/${privateSoldOutTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .set('x-event-access-code', 'WRONG')
      .send({ quantity: 1 })
      .expect(403);

    const privJoin = await request(app.getHttpServer())
      .post(
        `/api/v1/events/${privateEventId}/ticket-types/${privateSoldOutTt.id}/waitlist`,
      )
      .set('Authorization', auth)
      .set('x-event-access-code', 'PRIVATE-PASS-99')
      .send({ quantity: 1 })
      .expect(201);
    expect((privJoin.body as { entry: WaitlistEntryPayload }).entry.status).toBe(
      'waiting',
    );

    // Body accessCode also accepted on private events (matching ADR-0003 / bookings)
    const attendeeBody = await registerAndLogin('wl-rules-body');
    const privJoinBody = await request(app.getHttpServer())
      .post(
        `/api/v1/events/${privateEventId}/ticket-types/${privateSoldOutTt.id}/waitlist`,
      )
      .set('Authorization', `Bearer ${attendeeBody.accessToken}`)
      .send({ quantity: 1, accessCode: 'PRIVATE-PASS-99' })
      .expect(201);
    expect(
      (privJoinBody.body as { entry: WaitlistEntryPayload }).entry.status,
    ).toBe('waiting');
  });

  it('handles join, FIFO queue positions, leave, offered 409, IDOR, recent filtering, and concurrent duplicate joins', async () => {
    const host = await registerAndLogin('wl-flow-host');
    const user1 = await registerAndLogin('wl-u1');
    const user2 = await registerAndLogin('wl-u2');
    const user3 = await registerAndLogin('wl-u3');
    const user4 = await registerAndLogin('wl-u4');

    const orgId = await createApprovedOrg(host.accessToken, 'flow');
    const eventId = await createEvent(host.accessToken, orgId);
    const tt = await createTicketType(eventId, {
      quantity: 10,
      quantitySold: 6,
      quantityReserved: 4,
      status: 'active',
    });

    // User 1 joins -> position 1
    const join1 = await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user1.accessToken}`)
      .send({ quantity: 2 })
      .expect(201);
    const entry1 = (join1.body as { entry: WaitlistEntryPayload }).entry;
    expect(entry1.status).toBe('waiting');
    expect(entry1.quantity).toBe(2);
    expect(entry1.queuePosition).toBe(1);
    expect(entry1.offerExpiresAt).toBeNull();

    // Duplicate active entry rejected (409)
    await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user1.accessToken}`)
      .send({ quantity: 1 })
      .expect(409);

    // User 2 joins -> position 2; User 3 joins -> position 3
    const join2 = await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .send({ quantity: 1 })
      .expect(201);
    expect(
      (join2.body as { entry: WaitlistEntryPayload }).entry.queuePosition,
    ).toBe(2);

    const join3 = await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user3.accessToken}`)
      .send({ quantity: 1 })
      .expect(201);
    expect(
      (join3.body as { entry: WaitlistEntryPayload }).entry.queuePosition,
    ).toBe(3);

    // User 3 cannot cancel User 1's entry (scoped to own userId -> 404), entry 1 stays waiting
    // First test against a ticket type where User 3 has no entry vs own entry:
    const ttOther = await createTicketType(eventId, {
      quantity: 2,
      quantitySold: 2,
    });
    await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/ticket-types/${ttOther.id}/waitlist`)
      .set('Authorization', `Bearer ${user1.accessToken}`)
      .send({ quantity: 1 })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/events/${eventId}/ticket-types/${ttOther.id}/waitlist`)
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .expect(404);

    const [stillWaiting] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, entry1.id));
    expect(stillWaiting.status).toBe('waiting');

    // User 2 leaves (soft cancel -> status 'cancelled', row remains in DB)
    const leave2 = await request(app.getHttpServer())
      .delete(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .expect(200);
    const leave2Entry = (leave2.body as { entry: WaitlistEntryPayload }).entry;
    expect(leave2Entry.status).toBe('cancelled');
    expect(leave2Entry.queuePosition).toBeNull();

    // Double cancel returns 404
    await request(app.getHttpServer())
      .delete(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .expect(404);

    // User 3's dynamic FIFO queue position moves from 3 -> 2
    const me3 = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${user3.accessToken}`)
      .expect(200);
    const entries3 = (me3.body as { entries: WaitlistEntryPayload[] }).entries;
    expect(entries3).toHaveLength(1);
    expect(entries3[0].queuePosition).toBe(2);
    expect(entries3[0].event?.id).toBe(eventId);
    expect(entries3[0].ticketType?.id).toBe(tt.id);

    // User 2's recent cancelled entry appears with queuePosition: null
    const me2 = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .expect(200);
    const entries2 = (me2.body as { entries: WaitlistEntryPayload[] }).entries;
    expect(entries2).toHaveLength(1);
    expect(entries2[0].status).toBe('cancelled');
    expect(entries2[0].queuePosition).toBeNull();

    // Rejoin allowed after cancellation
    const rejoin2 = await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .send({ quantity: 2 })
      .expect(201);
    expect(
      (rejoin2.body as { entry: WaitlistEntryPayload }).entry.queuePosition,
    ).toBe(3);

    // Offered entry: DELETE returns 409, GET /me returns queuePosition: null and offerExpiresAt
    const offerExpiresAt = new Date(Date.now() + 15 * 60_000);
    await testDb.db
      .update(waitlistEntries)
      .set({ status: 'offered', offerExpiresAt })
      .where(eq(waitlistEntries.id, entry1.id));

    await request(app.getHttpServer())
      .delete(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
      .set('Authorization', `Bearer ${user1.accessToken}`)
      .expect(409);

    const me1 = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${user1.accessToken}`)
      .expect(200);
    const me1Entry = (
      me1.body as { entries: WaitlistEntryPayload[] }
    ).entries.find((e) => e.id === entry1.id);
    expect(me1Entry?.status).toBe('offered');
    expect(me1Entry?.queuePosition).toBeNull();
    expect(me1Entry?.offerExpiresAt).toBe(offerExpiresAt.toISOString());

    // Old inactive entry (> 30 days) excluded from GET /me
    const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    const oldTt = await createTicketType(eventId, { quantity: 1, quantitySold: 1 });
    await testDb.db.insert(waitlistEntries).values({
      eventId,
      ticketTypeId: oldTt.id,
      userId: user2.userId,
      quantity: 1,
      status: 'expired',
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    const me2AfterOld = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${user2.accessToken}`)
      .expect(200);
    expect(
      (me2AfterOld.body as { entries: WaitlistEntryPayload[] }).entries.some(
        (e) => e.ticketType?.id === oldTt.id,
      ),
    ).toBe(false);

    // Concurrent duplicate joins: exactly 1 succeeds (201), 9 fail (409)
    const concurrentResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app.getHttpServer())
          .post(`/api/v1/events/${eventId}/ticket-types/${tt.id}/waitlist`)
          .set('Authorization', `Bearer ${user4.accessToken}`)
          .send({ quantity: 1 }),
      ),
    );
    const statusCodes = concurrentResults.map((r) => r.status);
    expect(statusCodes.filter((s) => s === 201)).toHaveLength(1);
    expect(statusCodes.filter((s) => s === 409)).toHaveLength(9);

    const user4Rows = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.userId, user4.userId));
    expect(user4Rows).toHaveLength(1);
  });

  it('breaks identical created_at ties deterministically by id ASC and caps GET /me at 50 entries', async () => {
    const host = await registerAndLogin('wl-tie-host');
    const userA = await registerAndLogin('wl-tie-a');
    const userB = await registerAndLogin('wl-tie-b');
    const userBulk = await registerAndLogin('wl-bulk');

    const orgId = await createApprovedOrg(host.accessToken, 'tie');
    const eventId = await createEvent(host.accessToken, orgId);
    const tieTt = await createTicketType(eventId, {
      quantity: 2,
      quantitySold: 2,
    });

    const fixedTime = new Date('2026-12-20T12:00:00.000Z');
    const [insertedA] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId,
        ticketTypeId: tieTt.id,
        userId: userA.userId,
        quantity: 1,
        status: 'waiting',
        createdAt: fixedTime,
        updatedAt: fixedTime,
      })
      .returning();
    const [insertedB] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId,
        ticketTypeId: tieTt.id,
        userId: userB.userId,
        quantity: 1,
        status: 'waiting',
        createdAt: fixedTime,
        updatedAt: fixedTime,
      })
      .returning();

    const [expectedFirst, expectedSecond] =
      insertedA.id < insertedB.id ? [userA, userB] : [userB, userA];

    const firstRes = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${expectedFirst.accessToken}`)
      .expect(200);
    const secondRes = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${expectedSecond.accessToken}`)
      .expect(200);

    expect(
      (firstRes.body as { entries: WaitlistEntryPayload[] }).entries[0]
        .queuePosition,
    ).toBe(1);
    expect(
      (secondRes.body as { entries: WaitlistEntryPayload[] }).entries[0]
        .queuePosition,
    ).toBe(2);

    // Insert 55 recent entries across separate ticket types and verify limit 50
    const bulkTts = await testDb.db
      .insert(ticketTypes)
      .values(
        Array.from({ length: 55 }, (_, i) => ({
          eventId,
          name: `Bulk Tier ${i}`,
          priceInPaise: 10000,
          quantity: 1,
          quantitySold: 1,
          status: 'sold_out',
        })),
      )
      .returning();

    await testDb.db.insert(waitlistEntries).values(
      bulkTts.map((t) => ({
        eventId,
        ticketTypeId: t.id,
        userId: userBulk.userId,
        quantity: 1,
        status: 'waiting' as const,
      })),
    );

    const bulkRes = await request(app.getHttpServer())
      .get('/api/v1/waitlist/me')
      .set('Authorization', `Bearer ${userBulk.accessToken}`)
      .expect(200);
    expect(
      (bulkRes.body as { entries: WaitlistEntryPayload[] }).entries,
    ).toHaveLength(50);
  });
});
