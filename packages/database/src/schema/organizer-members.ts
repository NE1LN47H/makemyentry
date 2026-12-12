import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { users } from './users.js';
import { organizers } from './organizers.js';

export const ORGANIZER_ROLES = [
  'owner',
  'admin',
  'event_manager',
  'staff',
] as const;

export type OrganizerRole = (typeof ORGANIZER_ROLES)[number];

export const organizerMembers = pgTable(
  'organizer_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    organizerId: uuid('organizer_id')
      .notNull()
      .references(() => organizers.id, { onDelete: 'cascade' }),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    role: varchar('role', { length: 30 }).notNull(),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('organizer_members_unique')
      .on(table.organizerId, table.userId),

    index('organizer_members_user_id_idx')
      .on(table.userId),

    uniqueIndex('organizer_members_single_owner_unique')
      .on(table.organizerId)
      .where(sql`${table.role} = 'owner'`),

    check(
      'organizer_members_valid_role',
      sql`${table.role} IN ('owner', 'admin', 'event_manager', 'staff')`,
    ),
  ],
);
