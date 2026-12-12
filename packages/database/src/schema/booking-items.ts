
import {
  pgTable,
  uuid,
  integer,
  timestamp,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { sql } from 'drizzle-orm';
import { bookings } from './bookings.js';
import { ticketTypes } from './ticket-types.js';

export const bookingItems = pgTable(
  'booking_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),

    ticketTypeId: uuid('ticket_type_id')
      .notNull()
      .references(() => ticketTypes.id, { onDelete: 'restrict' }),

    quantity: integer('quantity').notNull(),

    unitPriceInPaise: integer('unit_price_in_paise')
      .notNull(),

    totalPriceInPaise: integer('total_price_in_paise')
      .notNull(),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('booking_items_booking_ticket_unique')
      .on(table.bookingId, table.ticketTypeId),

    index('booking_items_ticket_type_id_idx')
      .on(table.ticketTypeId),

    check(
      'booking_items_valid_quantity',
      sql`${table.quantity} > 0`,
    ),

    check(
      'booking_items_valid_prices',
      sql`${table.unitPriceInPaise} >= 0 AND ${table.totalPriceInPaise} = ${table.quantity} * ${table.unitPriceInPaise}`,
    ),
  ],
);
