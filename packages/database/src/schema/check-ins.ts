import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';
import { events } from './events.js';
import { tickets } from './tickets.js';
import { users } from './users.js';

export const checkInResultEnum = pgEnum('check_in_result', [
  'success',
  'already_used',
  'cancelled',
  'invalid',
  'wrong_event',
]);

export const checkIns = pgTable(
  'check_ins',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    ticketId: uuid('ticket_id').references(() => tickets.id, {
      onDelete: 'restrict',
    }),

    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),

    staffUserId: uuid('staff_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    result: checkInResultEnum('result').notNull(),

    scannedReference: varchar('scanned_reference', { length: 128 }),

    checkedInAt: timestamp('checked_in_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('check_ins_event_id_idx').on(table.eventId),
    index('check_ins_ticket_id_idx').on(table.ticketId),
  ],
);
