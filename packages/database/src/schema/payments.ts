
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  integer,
  timestamp,
  check,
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
      .notNull(),
  },
  (table) => [
    uniqueIndex('payments_provider_payment_unique')
      .on(table.provider, table.providerPaymentId),

    check(
      'payments_valid_amount',
      sql`${table.amountInPaise} > 0`,
    ),
  ],
);
