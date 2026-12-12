
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';

import { sql } from 'drizzle-orm';
import { organizers } from './organizers.js';
import { users } from './users.js';
import { venues } from './venues.js';

export const eventStatusEnum = pgEnum('event_status', [
  'draft',
  'published',
  'cancelled',
  'completed',
]);

export const eventVisibilityEnum = pgEnum('event_visibility', [
  'public',
  'private',
]);

export const eventFormatEnum = pgEnum('event_format', [
  'in_person',
  'online',
  'hybrid',
]);

export const events = pgTable(
  'events',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    organizerId: uuid('organizer_id')
      .notNull()
      .references(() => organizers.id, { onDelete: 'restrict' }),

    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    venueId: uuid('venue_id')
      .references(() => venues.id, { onDelete: 'restrict' }),

    format: eventFormatEnum('format')
      .default('in_person')
      .notNull(),

    title: varchar('title', { length: 200 }).notNull(),

    slug: varchar('slug', { length: 220 }).notNull(),

    summary: varchar('summary', { length: 300 }),

    description: text('description'),

    coverImageUrl: varchar('cover_image_url', { length: 500 }),

    status: eventStatusEnum('status')
      .default('draft')
      .notNull(),

    visibility: eventVisibilityEnum('visibility')
      .default('public')
      .notNull(),

    accessCodeHash: text('access_code_hash'),

    startsAt: timestamp('starts_at', {
      withTimezone: true,
    }).notNull(),

    endsAt: timestamp('ends_at', {
      withTimezone: true,
    }).notNull(),

    timezone: varchar('timezone', { length: 100 })
      .default('Asia/Kolkata')
      .notNull(),

    publishedAt: timestamp('published_at', {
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
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('events_organizer_slug_unique')
      .on(table.organizerId, table.slug),

    index('events_organizer_status_starts_idx')
      .on(table.organizerId, table.status, table.startsAt),

    index('events_public_discovery_idx')
      .on(table.status, table.visibility, table.startsAt),

    index('events_venue_id_idx')
      .on(table.venueId),

    check(
      'events_valid_date_range',
      sql`${table.endsAt} > ${table.startsAt}`,
    ),
  ],
);
