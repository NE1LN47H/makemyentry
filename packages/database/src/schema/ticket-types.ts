
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  timestamp,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { sql } from 'drizzle-orm';
import { events } from './events.js';

export const ticketTypes = pgTable(
  'ticket_types',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),

    name: varchar('name', { length: 100 }).notNull(),

    description: text('description'),

    priceInPaise: integer('price_in_paise')
      .default(0)
      .notNull(),

    quantity: integer('quantity').notNull(),
    quantitySold: integer('quantity_sold').default(0).notNull(),
quantityReserved: integer('quantity_reserved').default(0).notNull(),

    minPerOrder: integer('min_per_order')
      .default(1)
      .notNull(),

    maxPerOrder: integer('max_per_order')
      .default(4)
      .notNull(),

    salesStartAt: timestamp('sales_start_at', {
      withTimezone: true,
    }),

    salesEndAt: timestamp('sales_end_at', {
      withTimezone: true,
    }),

    status: varchar('status', { length: 20 })
      .default('active')
      .notNull(),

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
  (table) => [
    uniqueIndex('ticket_types_event_name_unique')
      .on(table.eventId, table.name),

    index('ticket_types_event_id_idx')
      .on(table.eventId),

    check(
      'ticket_types_valid_price',
      sql`${table.priceInPaise} >= 0`,
    ),

    check(
      'ticket_types_valid_quantity',
      sql`${table.quantity} >= 0`,
    ),

    check(
      'ticket_types_valid_order_limits',
      sql`${table.minPerOrder} >= 1 AND ${table.maxPerOrder} >= ${table.minPerOrder}`,
    ),

    check(
      'ticket_types_valid_sales_period',
      sql`${table.salesStartAt} IS NULL OR ${table.salesEndAt} IS NULL OR ${table.salesEndAt} > ${table.salesStartAt}`,
    ),

    check(
      'ticket_types_valid_status',
      sql`${table.status} IN ('active', 'paused', 'sold_out')`,
    ),
    
    check(
      'ticket_types_valid_inventory',
      sql`${table.quantitySold} >= 0 AND ${table.quantityReserved} >= 0 AND ${table.quantitySold} + ${table.quantityReserved} <= ${table.quantity}`,
    ),
  ],
);
