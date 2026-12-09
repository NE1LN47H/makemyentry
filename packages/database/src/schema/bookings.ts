
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  integer,
  timestamp,
  check,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { sql } from 'drizzle-orm';
import { users } from './users.js';
import { events } from './events.js';

export const bookingStatusEnum = pgEnum('booking_status', [
  'pending',
  'confirmed',
  'cancelled',
  'expired',
  'refunded',
]);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    bookingReference: varchar('booking_reference', {
      length: 30,
    }).notNull(),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),

    status: bookingStatusEnum('status')
      .default('pending')
      .notNull(),

    subtotalInPaise: integer('subtotal_in_paise')
      .notNull(),

    totalInPaise: integer('total_in_paise')
      .notNull(),

    currency: varchar('currency', { length: 3 })
      .default('INR')
      .notNull(),

    expiresAt: timestamp('expires_at', {
      withTimezone: true,
    }),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp('updated_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('bookings_reference_unique')
      .on(table.bookingReference),

    check(
      'bookings_valid_amounts',
      sql`${table.subtotalInPaise} >= 0 AND ${table.totalInPaise} >= ${table.subtotalInPaise}`,
    ),
  ],
);
