import { waitlistEntries, waitlistStatusEnum } from '@makemyentry/database';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('waitlist_entries Drizzle schema definition', () => {
  it('defines waitlist_status enum with required values', () => {
    expect(waitlistStatusEnum.enumName).toBe('waitlist_status');
    expect(waitlistStatusEnum.enumValues).toEqual([
      'waiting',
      'offered',
      'claimed',
      'expired',
      'cancelled',
    ]);
  });

  it('defines waitlist_entries columns, foreign keys, check constraint, and indexes', () => {
    const config = getTableConfig(waitlistEntries);

    expect(config.name).toBe('waitlist_entries');

    const columnsByName = new Map(
      config.columns.map((column) => [column.name, column]),
    );
    expect([...columnsByName.keys()]).toEqual([
      'id',
      'event_id',
      'ticket_type_id',
      'user_id',
      'quantity',
      'status',
      'offer_expires_at',
      'offered_booking_id',
      'created_at',
      'updated_at',
    ]);

    expect(columnsByName.get('id')?.primary).toBe(true);
    expect(columnsByName.get('quantity')?.notNull).toBe(true);
    expect(columnsByName.get('status')?.notNull).toBe(true);
    expect(columnsByName.get('status')?.default).toBe('waiting');
    expect(columnsByName.get('offer_expires_at')?.notNull).toBe(false);
    expect(columnsByName.get('offered_booking_id')?.notNull).toBe(false);
    expect(columnsByName.get('created_at')?.notNull).toBe(true);
    expect(columnsByName.get('updated_at')?.notNull).toBe(true);

    const fkDetails = config.foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      foreignTable: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));

    expect(fkDetails).toEqual(
      expect.arrayContaining([
        { columns: ['event_id'], foreignTable: 'events', onDelete: 'restrict' },
        {
          columns: ['ticket_type_id'],
          foreignTable: 'ticket_types',
          onDelete: 'restrict',
        },
        { columns: ['user_id'], foreignTable: 'users', onDelete: 'restrict' },
        {
          columns: ['offered_booking_id'],
          foreignTable: 'bookings',
          onDelete: 'set null',
        },
      ]),
    );

    const checkNames = config.checks.map((c) => c.name);
    expect(checkNames).toContain('waitlist_entries_valid_quantity');

    const indexByName = new Map(
      config.indexes.map((idx) => [idx.config.name, idx.config]),
    );

    const activeUnique = indexByName.get(
      'waitlist_entries_active_user_ticket_unique',
    );
    expect(activeUnique?.unique).toBe(true);
    expect(activeUnique?.where).toBeDefined();

    const fifoIdx = indexByName.get('waitlist_entries_fifo_idx');
    expect(fifoIdx?.unique).toBe(false);
    expect(fifoIdx?.columns).toHaveLength(3);
  });

  it('includes a matching Drizzle SQL migration and journal entry', () => {
    const drizzleDir = resolve(
      process.cwd(),
      '../../packages/database/drizzle',
    );
    const journal = JSON.parse(
      readFileSync(resolve(drizzleDir, 'meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ idx: number; tag: string }> };

    const waitlistMigration = journal.entries.find(
      (entry) => entry.tag === '0020_stale_iron_patriot',
    );
    expect(waitlistMigration?.idx).toBe(20);
    expect(waitlistMigration?.tag).toBe('0020_stale_iron_patriot');

    const sqlContent = readFileSync(
      resolve(drizzleDir, '0020_stale_iron_patriot.sql'),
      'utf8',
    );
    expect(sqlContent).toContain(
      `CREATE TYPE "public"."waitlist_status" AS ENUM('waiting', 'offered', 'claimed', 'expired', 'cancelled')`,
    );
    expect(sqlContent).toContain('CREATE TABLE "waitlist_entries"');
    expect(sqlContent).toContain('ON DELETE set null');
    expect(sqlContent).toContain(
      'CREATE UNIQUE INDEX "waitlist_entries_active_user_ticket_unique"',
    );
    expect(sqlContent).toContain(
      `WHERE "waitlist_entries"."status" IN ('waiting', 'offered')`,
    );
    expect(sqlContent).toContain('CREATE INDEX "waitlist_entries_fifo_idx"');
    expect(sqlContent).toContain(
      'CONSTRAINT "waitlist_entries_valid_quantity" CHECK ("waitlist_entries"."quantity" > 0)',
    );
  });
});
