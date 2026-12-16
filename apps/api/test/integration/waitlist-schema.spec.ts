import {
  bookings,
  events,
  organizerMembers,
  organizers,
  ticketTypes,
  users,
  waitlistEntries,
  waitlistStatusEnum,
} from '@makemyentry/database';
import { eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  createIntegrationTestDb,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Waitlist schema & constraints (integration)', () => {
  let testDb: IntegrationTestDb;
  const createdUserIds: string[] = [];
  const createdOrganizerIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdWaitlistIds: string[] = [];

  beforeAll(() => {
    testDb = createIntegrationTestDb();
  });

  afterAll(async () => {
    if (createdWaitlistIds.length > 0) {
      await testDb.db
        .delete(waitlistEntries)
        .where(inArray(waitlistEntries.id, createdWaitlistIds));
    }
    if (createdEventIds.length > 0) {
      await testDb.db
        .delete(waitlistEntries)
        .where(inArray(waitlistEntries.eventId, createdEventIds));
    }
    if (createdBookingIds.length > 0) {
      await testDb.db
        .delete(bookings)
        .where(inArray(bookings.id, createdBookingIds));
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

  async function createFixture() {
    const suffix = randomUUID();
    const [host] = await testDb.db
      .insert(users)
      .values({
        name: 'Waitlist Host',
        email: `wl-host.${suffix}@example.com`,
      })
      .returning();
    const [attendee] = await testDb.db
      .insert(users)
      .values({
        name: 'Waitlist Attendee',
        email: `wl-attendee.${suffix}@example.com`,
      })
      .returning();
    createdUserIds.push(host.id, attendee.id);

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Waitlist Org ${suffix}`,
        slug: `wl-org-${suffix}`,
        createdBy: host.id,
      })
      .returning();
    createdOrganizerIds.push(org.id);

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org.id,
        createdBy: host.id,
        title: 'Waitlist Event',
        slug: `wl-evt-${suffix}`,
        startsAt: new Date('2027-08-01T10:00:00.000Z'),
        endsAt: new Date('2027-08-01T14:00:00.000Z'),
      })
      .returning();
    createdEventIds.push(event.id);

    const [ticketTypeA] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event.id,
        name: 'General Admission',
        priceInPaise: 50000,
        quantity: 10,
      })
      .returning();

    const [ticketTypeB] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event.id,
        name: 'VIP Pass',
        priceInPaise: 150000,
        quantity: 5,
      })
      .returning();

    return { suffix, host, attendee, org, event, ticketTypeA, ticketTypeB };
  }

  it('defines waitlist_status enum, timezone-aware timestamps, and required indexes in PostgreSQL', async () => {
    const enumRows = await testDb.db.execute<{ enumlabel: string }>(sql`
      SELECT e.enumlabel
      FROM pg_type t
      JOIN pg_enum e ON t.oid = e.enumtypid
      WHERE t.typname = 'waitlist_status'
      ORDER BY e.enumsortorder
    `);

    expect(enumRows.map((row) => row.enumlabel)).toEqual([
      'waiting',
      'offered',
      'claimed',
      'expired',
      'cancelled',
    ]);
    expect(waitlistStatusEnum.enumValues).toEqual([
      'waiting',
      'offered',
      'claimed',
      'expired',
      'cancelled',
    ]);

    const columnRows = await testDb.db.execute<{
      column_name: string;
      data_type: string;
      is_nullable: string;
    }>(sql`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'waitlist_entries'
    `);

    const byColumn = new Map(
      columnRows.map((row) => [row.column_name, row]),
    );
    expect(byColumn.get('offer_expires_at')?.data_type).toBe(
      'timestamp with time zone',
    );
    expect(byColumn.get('offer_expires_at')?.is_nullable).toBe('YES');
    expect(byColumn.get('offered_booking_id')?.is_nullable).toBe('YES');
    expect(byColumn.get('created_at')?.data_type).toBe(
      'timestamp with time zone',
    );
    expect(byColumn.get('updated_at')?.data_type).toBe(
      'timestamp with time zone',
    );

    const indexRows = await testDb.db.execute<{
      indexname: string;
      indexdef: string;
    }>(sql`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'waitlist_entries'
    `);

    const indexMap = new Map(
      indexRows.map((row) => [row.indexname, row.indexdef]),
    );
    expect(indexMap.has('waitlist_entries_fifo_idx')).toBe(true);
    expect(indexMap.get('waitlist_entries_fifo_idx')).toContain(
      '(ticket_type_id, status, created_at)',
    );
    expect(indexMap.has('waitlist_entries_active_user_ticket_unique')).toBe(
      true,
    );
    expect(
      indexMap.get('waitlist_entries_active_user_ticket_unique'),
    ).toContain('UNIQUE INDEX');
  });

  function getPgErrorCode(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null) {
      return undefined;
    }
    const err = error as { code?: unknown; cause?: { code?: unknown } };
    if (typeof err.code === 'string') {
      return err.code;
    }
    if (typeof err.cause?.code === 'string') {
      return err.cause.code;
    }
    return undefined;
  }

  async function expectPgErrorCode(
    promise: Promise<unknown>,
    expectedCode: string,
  ): Promise<void> {
    try {
      await promise;
      throw new Error(`Expected PostgreSQL error ${expectedCode}, but succeeded`);
    } catch (error) {
      expect(getPgErrorCode(error)).toBe(expectedCode);
    }
  }

  it('enforces foreign keys, positive quantity, and nullable offer columns', async () => {
    const { attendee, event, ticketTypeA, ticketTypeB } = await createFixture();

    const [entry] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 2,
      })
      .returning();
    createdWaitlistIds.push(entry.id);

    expect(entry.status).toBe('waiting');
    expect(entry.offerExpiresAt).toBeNull();
    expect(entry.offeredBookingId).toBeNull();
    expect(entry.createdAt).toBeInstanceOf(Date);
    expect(entry.updatedAt).toBeInstanceOf(Date);

    // Quantity <= 0 rejected by CHECK constraint (23514), isolated on ticketTypeB
    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: ticketTypeB.id,
        userId: attendee.id,
        quantity: 0,
      }),
      '23514',
    );

    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: ticketTypeB.id,
        userId: attendee.id,
        quantity: -1,
      }),
      '23514',
    );

    // Invalid foreign keys rejected by FK constraint (23503), isolated from active unique key
    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: randomUUID(),
        ticketTypeId: ticketTypeB.id,
        userId: attendee.id,
        quantity: 1,
      }),
      '23503',
    );

    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: randomUUID(),
        userId: attendee.id,
        quantity: 1,
      }),
      '23503',
    );

    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: ticketTypeB.id,
        userId: randomUUID(),
        quantity: 1,
      }),
      '23503',
    );
  });

  it('sets offered_booking_id to NULL when referenced booking is deleted', async () => {
    const { suffix, attendee, event, ticketTypeA } = await createFixture();

    const [booking] = await testDb.db
      .insert(bookings)
      .values({
        bookingReference: `MME-WL-${suffix.slice(0, 8).toUpperCase()}`,
        userId: attendee.id,
        eventId: event.id,
        status: 'pending',
        subtotalInPaise: 50000,
        totalInPaise: 50000,
        expiresAt: new Date('2027-08-01T09:00:00.000Z'),
      })
      .returning();
    createdBookingIds.push(booking.id);

    const offerExpiresAt = new Date('2027-08-01T14:45:00+05:30');
    const [entry] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 1,
        status: 'offered',
        offerExpiresAt,
        offeredBookingId: booking.id,
      })
      .returning();
    createdWaitlistIds.push(entry.id);

    expect(entry.offeredBookingId).toBe(booking.id);
    expect(entry.offerExpiresAt?.toISOString()).toBe('2027-08-01T09:15:00.000Z');

    await testDb.db.delete(bookings).where(eq(bookings.id, booking.id));

    const [afterDelete] = await testDb.db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.id, entry.id));

    expect(afterDelete).toBeDefined();
    expect(afterDelete.offeredBookingId).toBeNull();
  });

  it('enforces partial unique active index while allowing rejoin after inactive states and separate ticket types', async () => {
    const { attendee, event, ticketTypeA, ticketTypeB } = await createFixture();

    // First active ('waiting') entry on ticketTypeA
    const [first] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 1,
        status: 'waiting',
      })
      .returning();
    createdWaitlistIds.push(first.id);

    // Duplicate 'waiting' entry for same user + ticketTypeA rejected (23505)
    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 2,
        status: 'waiting',
      }),
      '23505',
    );

    // Duplicate 'offered' entry while 'waiting' exists rejected (23505)
    await expectPgErrorCode(
      testDb.db.insert(waitlistEntries).values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 1,
        status: 'offered',
      }),
      '23505',
    );

    // Separate ticket type (ticketTypeB) allowed for same user concurrently
    const [otherTicketTypeEntry] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId: event.id,
        ticketTypeId: ticketTypeB.id,
        userId: attendee.id,
        quantity: 1,
        status: 'waiting',
      })
      .returning();
    createdWaitlistIds.push(otherTicketTypeEntry.id);

    // Cancelling first entry allows a new active entry on ticketTypeA
    await testDb.db
      .update(waitlistEntries)
      .set({ status: 'cancelled' })
      .where(eq(waitlistEntries.id, first.id));

    const [afterCancel] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 2,
        status: 'offered',
      })
      .returning();
    createdWaitlistIds.push(afterCancel.id);

    // Expiring offered entry allows a new active entry on ticketTypeA
    await testDb.db
      .update(waitlistEntries)
      .set({ status: 'expired' })
      .where(eq(waitlistEntries.id, afterCancel.id));

    const [afterExpire] = await testDb.db
      .insert(waitlistEntries)
      .values({
        eventId: event.id,
        ticketTypeId: ticketTypeA.id,
        userId: attendee.id,
        quantity: 1,
        status: 'waiting',
      })
      .returning();
    createdWaitlistIds.push(afterExpire.id);
  });
});
