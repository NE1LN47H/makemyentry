
import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import { users } from './users.js';

export const organizers = pgTable('organizers', {
  id: uuid('id').defaultRandom().primaryKey(),

  name: varchar('name', { length: 200 }).notNull(),

  slug: varchar('slug', { length: 220 }).notNull().unique(),

  description: text('description'),

  logoUrl: varchar('logo_url', { length: 500 }),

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
