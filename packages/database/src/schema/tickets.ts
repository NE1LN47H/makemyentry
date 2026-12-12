import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { bookingItems } from './booking-items.js';
import { bookings } from './bookings.js';
import { events } from './events.js';
import { ticketTypes } from './ticket-types.js';
import { users } from './users.js';

export const ticketStatusEnum = pgEnum('ticket_status', [
  'valid',
  'used',
  'cancelled',
]);

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    ticketCode: varchar('ticket_code', { length: 32 }).notNull(),

    qrToken: varchar('qr_token', { length: 128 }).notNull(),

    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),

    bookingItemId: uuid('booking_item_id')
      .notNull()
      .references(() => bookingItems.id, { onDelete: 'restrict' }),

    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),

    ticketTypeId: uuid('ticket_type_id')
      .notNull()
      .references(() => ticketTypes.id, { onDelete: 'restrict' }),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    status: ticketStatusEnum('status').default('valid').notNull(),

    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('tickets_code_unique').on(table.ticketCode),
    uniqueIndex('tickets_qr_token_unique').on(table.qrToken),
    index('tickets_booking_id_idx').on(table.bookingId),
    index('tickets_user_id_idx').on(table.userId),
    index('tickets_event_status_idx').on(table.eventId, table.status),
  ],
);
