
import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';

import { organizers } from './organizers.js';

export const venues = pgTable(
  'venues',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    organizerId: uuid('organizer_id')
      .notNull()
      .references(() => organizers.id, { onDelete: 'restrict' }),

    name: varchar('name', { length: 200 }).notNull(),

    description: text('description'),

    addressLine1: varchar('address_line_1', { length: 200 }),

    addressLine2: varchar('address_line_2', { length: 200 }),

    city: varchar('city', { length: 100 }),

    state: varchar('state', { length: 100 }),

    postalCode: varchar('postal_code', { length: 20 }),

    countryCode: varchar('country_code', { length: 2 }),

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
  },
  (table) => [index('venues_organizer_id_idx').on(table.organizerId)],
);
