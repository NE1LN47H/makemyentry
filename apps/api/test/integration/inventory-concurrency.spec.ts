import {
  events,
  organizerMembers,
  organizers,
  ticketTypes,
  users,
} from '@makemyentry/database';
import { ConflictException } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { InventoryService } from '../../src/ticket-types/inventory.service.js';
import {
  createIntegrationTestDb,
  type IntegrationTestDb,
} from './db-test-helper.js';

describe('Atomic Inventory Concurrency (integration)', () => {
  let testDb: IntegrationTestDb;
  let inventoryService: InventoryService;
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];

  beforeAll(() => {
    testDb = createIntegrationTestDb();
    inventoryService = new InventoryService();
  });

  afterAll(async () => {
    if (createdEventIds.length > 0) {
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
    await testDb.close();
  });

  it('never oversells under 20 concurrent reservation attempts for 5 tickets', async () => {
    const suffix = randomUUID();
    const [user] = await testDb.db
      .insert(users)
      .values({
        name: 'Concurrency Host',
        email: `conc.${suffix}@example.com`,
      })
      .returning();
    createdUserIds.push(user.id);

    const [org] = await testDb.db
      .insert(organizers)
      .values({
        name: `Conc Org ${suffix}`,
        slug: `conc-org-${suffix}`,
        createdBy: user.id,
      })
      .returning();
    createdOrgIds.push(org.id);

    const [event] = await testDb.db
      .insert(events)
      .values({
        organizerId: org.id,
        createdBy: user.id,
        title: 'Sold Out Test Event',
        slug: `conc-evt-${suffix}`,
        format: 'online',
        status: 'published',
        startsAt: new Date('2027-07-01T10:00:00.000Z'),
        endsAt: new Date('2027-07-01T14:00:00.000Z'),
      })
      .returning();
    createdEventIds.push(event.id);

    const [tt] = await testDb.db
      .insert(ticketTypes)
      .values({
        eventId: event.id,
        name: 'Limited VIP',
        priceInPaise: 99900,
        quantity: 5,
        minPerOrder: 1,
        maxPerOrder: 2,
      })
      .returning();

    const attempts = Array.from({ length: 20 }, () =>
      testDb.db.transaction((tx) =>
        inventoryService.reserveItems(tx, event.id, [
          { ticketTypeId: tt.id, quantity: 1 },
        ]),
      ),
    );

    const results = await Promise.allSettled(attempts);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(5);
    expect(rejected).toHaveLength(15);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
    }

    const [finalRow] = await testDb.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, tt.id));

    expect(finalRow.quantityReserved).toBe(5);
    expect(finalRow.quantitySold).toBe(0);
    expect(finalRow.quantitySold + finalRow.quantityReserved).toBeLessThanOrEqual(
      finalRow.quantity,
    );
  });
});
