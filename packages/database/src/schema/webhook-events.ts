import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  text,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { paymentProviderEnum } from './payments.js';

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    provider: paymentProviderEnum('provider').notNull(),

    providerEventId: varchar('provider_event_id', {
      length: 255,
    }).notNull(),

    eventType: varchar('event_type', {
      length: 100,
    }).notNull(),

    payloadHash: varchar('payload_hash', {
      length: 64,
    }).notNull(),

    status: varchar('status', {
      length: 32,
    })
      .default('received')
      .notNull(),

    errorMessage: text('error_message'),

    processedAt: timestamp('processed_at', {
      withTimezone: true,
    }),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('webhook_events_provider_event_unique').on(
      table.provider,
      table.providerEventId,
    ),
    index('webhook_events_status_idx').on(table.status),
  ],
);
