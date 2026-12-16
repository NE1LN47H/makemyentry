import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { bookings } from './bookings.js';
import { events } from './events.js';
import { ticketTypes } from './ticket-types.js';
import { users } from './users.js';

export const waitlistStatusEnum = pgEnum('waitlist_status', [
  'waiting',
  'offered',
  'claimed',
  'expired',
  'cancelled',
]);

export const waitlistEntries = pgTable(
  'waitlist_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),

    ticketTypeId: uuid('ticket_type_id')
      .notNull()
      .references(() => ticketTypes.id, { onDelete: 'restrict' }),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    quantity: integer('quantity').notNull(),

    status: waitlistStatusEnum('status').default('waiting').notNull(),

    offerExpiresAt: timestamp('offer_expires_at', {
      withTimezone: true,
    }),

    offeredBookingId: uuid('offered_booking_id').references(() => bookings.id, {
      onDelete: 'set null',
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
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('waitlist_entries_active_user_ticket_unique')
      .on(table.userId, table.ticketTypeId)
      .where(sql`${table.status} IN ('waiting', 'offered')`),

    index('waitlist_entries_fifo_idx').on(
      table.ticketTypeId,
      table.status,
      table.createdAt,
    ),

    index('waitlist_entries_event_id_idx').on(table.eventId),

    index('waitlist_entries_user_id_idx').on(table.userId),

    index('waitlist_entries_offered_booking_id_idx').on(table.offeredBookingId),

    index('waitlist_entries_offered_expires_idx')
      .on(table.offerExpiresAt)
      .where(sql`${table.status} = 'offered'`),

    check('waitlist_entries_valid_quantity', sql`${table.quantity} > 0`),
  ],
);
