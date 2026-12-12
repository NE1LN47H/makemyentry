import {
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { users } from './users.js';

export const organizerApprovalStatusEnum = pgEnum(
  'organizer_approval_status',
  ['pending', 'approved', 'rejected', 'suspended'],
);

export const organizers = pgTable('organizers', {
  id: uuid('id').defaultRandom().primaryKey(),

  name: varchar('name', { length: 200 }).notNull(),

  slug: varchar('slug', { length: 220 }).notNull().unique(),

  description: text('description'),

  logoUrl: varchar('logo_url', { length: 500 }),

  approvalStatus: organizerApprovalStatusEnum('approval_status')
    .default('pending')
    .notNull(),

  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),

  createdAt: timestamp('created_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp('updated_at', {
    withTimezone: true,
  })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});
