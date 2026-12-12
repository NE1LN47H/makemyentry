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

import { organizers } from './organizers.js';
import { users } from './users.js';

export const organizerInvitations = pgTable(
  'organizer_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    organizerId: uuid('organizer_id')
      .notNull()
      .references(() => organizers.id, { onDelete: 'cascade' }),

    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    email: varchar('email', { length: 255 }).notNull(),

    role: varchar('role', { length: 30 }).notNull(),

    tokenHash: varchar('token_hash', { length: 128 }).notNull(),

    expiresAt: timestamp('expires_at', {
      withTimezone: true,
    }).notNull(),

    acceptedAt: timestamp('accepted_at', {
      withTimezone: true,
    }),

    revokedAt: timestamp('revoked_at', {
      withTimezone: true,
    }),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('organizer_invitations_token_hash_unique').on(table.tokenHash),
    index('organizer_invitations_org_email_idx').on(
      table.organizerId,
      table.email,
    ),
    check(
      'organizer_invitations_valid_role',
      sql`${table.role} IN ('admin', 'event_manager', 'staff')`,
    ),
  ],
);
