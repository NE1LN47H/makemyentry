
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  integer,
  timestamp,
  check,
  index,
  uniqueIndex,
  text,
} from 'drizzle-orm/pg-core';

import { sql } from 'drizzle-orm';
import { bookings } from './bookings.js';

export const paymentStatusEnum = pgEnum('payment_status', [
  'pending',
  'processing',
  'succeeded',
  'failed',
  'cancelled',
  'refunded',
  'partially_refunded',
]);

export const paymentProviderEnum = pgEnum('payment_provider', [
  'razorpay',
]);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),

    provider: paymentProviderEnum('provider')
      .notNull(),

    providerPaymentId: varchar('provider_payment_id', {
      length: 255,
    }),

    providerOrderId: varchar('provider_order_id', {
      length: 255,
    }),

    status: paymentStatusEnum('status')
      .default('pending')
      .notNull(),

    amountInPaise: integer('amount_in_paise')
      .notNull(),

    currency: varchar('currency', { length: 3 })
      .default('INR')
      .notNull(),

    failureReason: text('failure_reason'),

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
    uniqueIndex('payments_provider_payment_unique')
      .on(table.provider, table.providerPaymentId),

    index('payments_booking_id_idx')
      .on(table.bookingId),

    index('payments_provider_order_idx')
      .on(table.provider, table.providerOrderId),

    check(
      'payments_valid_amount',
      sql`${table.amountInPaise} > 0`,
    ),
  ],
);
