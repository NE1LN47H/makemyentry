import {
  events,
  organizerMembers,
  organizers,
  ticketTypes,
  users,
} from '@makemyentry/database';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createIntegrationTestDb, type IntegrationTestDb } from './db-test-helper.js';

describe('PostgreSQL schema constraints (integration)', () => {
  let testDb: IntegrationTestDb;
  const createdUserIds: string[] = [];
  const createdOrganizerIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdTicketTypeIds: string[] = [];

  beforeAll(() => {
    testDb = createIntegrationTestDb();
  });

  afterAll(async () => {
    if (createdTicketTypeIds.length > 0) {
      await testDb.db
        .delete(ticketTypes)
        .where(inArray(ticketTypes.id, createdTicketTypeIds));
    }
    if (createdEventIds.length > 0) {
      await testDb.db
        .delete(ticketTypes)
        .where(inArray(ticketTypes.eventId, createdEventIds));
      await testDb.db
        .delete(events)
        .where(inArray(events.id, createdEventIds));
    }
    if (createdOrganizerIds.length > 0) {
      await testDb.db
        .delete(organizerMembers)
        .where(inArray(organizerMembers.organizerId, createdOrganizerIds));
      await testDb.db
        .delete(organizers)
        .where(inArray(organizers.id, createdOrganizerIds));
    }
    if (createdUserIds.length > 0) {
      await testDb.db
        .delete(users)
        .where(inArray(users.id, createdUserIds));
    }
    await testDb.close();
  });

  it('enforces case-insensitive unique email on users', async () => {
    const suffix = randomUUID();
    const [u1] = await testDb.db
      .insert(users)
      .values({
        name: 'Test User One',
        email: `TestUser.${suffix}@Example.com`,
      })
      .returning();
    createdUserIds.push(u1.id);

    await expect(
      testDb.db.insert(users).values({
        name: 'Test User Duplicate',
        email: `testuser.${suffix}@example.com`,
      }),
    ).rejects.toThrow();
  });

  it('enforces organizer_members valid role and single-owner invariant', async () => {
    const suffix = randomUUID();
    const [owner] = await testDb.db
      .insert(users)
      .values({ name: 'Owner', email: `owner.${suffix}@example.com` })
      .returning();
    const [secondUser] = await testDb.db
      .insert(users)
      .values({ name: 'Second', email: `second.${suffix}@example.com` })
      .returning();
    createdUserIds.push(owner.id, secondUser.id);

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Org ${suffix}`,
        slug: `org-${suffix}`,
        createdBy: owner.id,
      })
      .returning();
    createdOrganizerIds.push(org.id);

    await testDb.db.insert(organizerMembers).values({
      organizerId: org.id,
      userId: owner.id,
      role: 'owner',
    });

    // Invalid role rejected
    await expect(
      testDb.db.insert(organizerMembers).values({
        organizerId: org.id,
        userId: secondUser.id,
        role: 'superadmin',
      }),
    ).rejects.toThrow();

    // Second owner rejected
    await expect(
      testDb.db.insert(organizerMembers).values({
        organizerId: org.id,
        userId: secondUser.id,
        role: 'owner',
      }),
    ).rejects.toThrow();

    // Non-owner role allowed
    await expect(
      testDb.db.insert(organizerMembers).values({
        organizerId: org.id,
        userId: secondUser.id,
        role: 'admin',
      }),
    ).resolves.toBeDefined();
  });

  it('enforces events_valid_date_range and ticket_types_valid_inventory', async () => {
    const suffix = randomUUID();
    const [user] = await testDb.db
      .insert(users)
      .values({ name: 'Event Host', email: `host.${suffix}@example.com` })
      .returning();
    createdUserIds.push(user.id);

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Host Org ${suffix}`,
        slug: `host-org-${suffix}`,
        createdBy: user.id,
      })
      .returning();
    createdOrganizerIds.push(org.id);

    const startsAt = new Date('2027-01-10T10:00:00.000Z');
    const invalidEndsAt = new Date('2027-01-10T09:00:00.000Z');
    const validEndsAt = new Date('2027-01-10T12:00:00.000Z');

    // endsAt <= startsAt rejected
    await expect(
      testDb.db.insert(events).values({
        organizerId: org.id,
        createdBy: user.id,
        title: 'Invalid Date Event',
        slug: `invalid-date-${suffix}`,
        startsAt,
        endsAt: invalidEndsAt,
      }),
    ).rejects.toThrow();

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org.id,
        createdBy: user.id,
        title: 'Valid Event',
        slug: `valid-event-${suffix}`,
        startsAt,
        endsAt: validEndsAt,
      })
      .returning();
    createdEventIds.push(event.id);

    const [ticketType] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event.id,
        name: 'General Admission',
        priceInPaise: 19900,
        quantity: 5,
      })
      .returning();
    createdTicketTypeIds.push(ticketType.id);

    // quantity_sold + quantity_reserved > quantity rejected
    await expect(
      testDb.db
        .update(ticketTypes)
        .set({ quantityReserved: 6 })
        .where(eq(ticketTypes.id, ticketType.id)),
    ).rejects.toThrow();
  });
});
