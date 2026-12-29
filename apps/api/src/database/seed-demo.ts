import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  bookingItems,
  bookings,
  checkIns,
  createDatabase,
  events,
  organizerMembers,
  organizers,
  ticketTypes,
  tickets,
  users,
  venues,
} from '@makemyentry/database';
import * as argon2 from 'argon2';
import { and, eq, inArray, sql } from 'drizzle-orm';

const DEMO_PASSWORD = 'DemoPass!123';
const DEMO_USERS = {
  organizer: {
    name: 'Demo Organizer',
    email: 'organizer@demo.makemyentry.in',
  },
  attendee: {
    name: 'Demo Attendee',
    email: 'attendee@demo.makemyentry.in',
  },
  secondAttendee: {
    name: 'Alex Demo',
    email: 'alex@demo.makemyentry.in',
  },
} as const;

const DEMO_ORG_SLUG = 'makemyentry-demo-live';
const DEMO_EVENT_SLUGS = [
  'bengaluru-indie-night-demo',
  'fullstack-ai-builders-demo',
  'remote-design-jam-demo',
] as const;

const DEMO_BOOKING_REF = 'MME-DEMO-0001';
const DEMO_TICKET_CODE = 'MME-TKT-DEMO-0001';
const DEMO_QR_TOKEN = 'mme_tkt_demo_indie_001';

function loadRootEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) return;
  for (const candidate of [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
  ]) {
    if (!existsSync(candidate)) continue;
    const raw = readFileSync(candidate, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    if (process.env.DATABASE_URL) break;
  }
}

function futureDate(daysFromNow: number, hourUtc: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  date.setUTCHours(hourUtc, 0, 0, 0);
  return date;
}

async function cleanDemoData(databaseUrl: string): Promise<void> {
  const { db, close } = (() => {
    const conn = createDatabase(databaseUrl);
    return { db: conn.db, close: () => conn.client.end() };
  })();

  try {
    const orgRows = await db
      .select({ id: organizers.id })
      .from(organizers)
      .where(eq(organizers.slug, DEMO_ORG_SLUG));
    const orgIds = orgRows.map((o) => o.id);

    if (orgIds.length > 0) {
      const evRows = await db
        .select({ id: events.id })
        .from(events)
        .where(inArray(events.organizerId, orgIds));
      const evIds = evRows.map((e) => e.id);

      if (evIds.length > 0) {
        await db.delete(checkIns).where(inArray(checkIns.eventId, evIds));
        await db.delete(tickets).where(inArray(tickets.eventId, evIds));
        const bkRows = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(inArray(bookings.eventId, evIds));
        const bkIds = bkRows.map((b) => b.id);
        if (bkIds.length > 0) {
          await db
            .delete(bookingItems)
            .where(inArray(bookingItems.bookingId, bkIds));
          await db.delete(bookings).where(inArray(bookings.id, bkIds));
        }
        await db.delete(ticketTypes).where(inArray(ticketTypes.eventId, evIds));
        await db.delete(events).where(inArray(events.id, evIds));
      }

      await db.delete(venues).where(inArray(venues.organizerId, orgIds));
      await db
        .delete(organizerMembers)
        .where(inArray(organizerMembers.organizerId, orgIds));
      await db.delete(organizers).where(inArray(organizers.id, orgIds));
    }

    const demoEmails = Object.values(DEMO_USERS).map((u) => u.email);
    await db
      .delete(users)
      .where(inArray(sql`lower(${users.email})`, demoEmails));

    console.log('Demo seed data cleaned successfully.');
  } finally {
    await close();
  }
}

async function seedDemoData(databaseUrl: string): Promise<void> {
  const conn = createDatabase(databaseUrl);
  const { db } = conn;

  try {
    const now = new Date();
    const passwordHash = await argon2.hash(DEMO_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    async function ensureUser(name: string, email: string) {
      const [existing] = await db
        .select()
        .from(users)
        .where(eq(sql`lower(${users.email})`, email.toLowerCase()))
        .limit(1);
      if (existing) return existing;

      const [created] = await db
        .insert(users)
        .values({
          name,
          email: email.toLowerCase(),
          passwordHash,
          emailVerifiedAt: now,
        })
        .returning();
      return created!;
    }

    const organizerUser = await ensureUser(
      DEMO_USERS.organizer.name,
      DEMO_USERS.organizer.email,
    );
    const attendeeUser = await ensureUser(
      DEMO_USERS.attendee.name,
      DEMO_USERS.attendee.email,
    );
    await ensureUser(
      DEMO_USERS.secondAttendee.name,
      DEMO_USERS.secondAttendee.email,
    );

    let [org] = await db
      .select()
      .from(organizers)
      .where(eq(organizers.slug, DEMO_ORG_SLUG))
      .limit(1);

    if (!org) {
      [org] = await db
        .insert(organizers)
        .values({
          name: 'MakeMyEntry Demo Live',
          slug: DEMO_ORG_SLUG,
          description:
            'Demo organizer account for Playwright, local testing, and UI verification.',
          approvalStatus: 'approved',
          createdBy: organizerUser.id,
        })
        .returning();
    }

    await db
      .insert(organizerMembers)
      .values({
        organizerId: org!.id,
        userId: organizerUser.id,
        role: 'owner',
      })
      .onConflictDoNothing();

    async function ensureVenue(
      name: string,
      city: string,
      state: string,
      addressLine1: string,
      postalCode: string,
    ) {
      const [existing] = await db
        .select()
        .from(venues)
        .where(and(eq(venues.organizerId, org!.id), eq(venues.name, name)))
        .limit(1);
      if (existing) return existing;

      const [created] = await db
        .insert(venues)
        .values({
          organizerId: org!.id,
          name,
          addressLine1,
          city,
          state,
          countryCode: 'IN',
          postalCode,
        })
        .returning();
      return created!;
    }

    const blrVenue = await ensureVenue(
      'Indiranagar Social Stage',
      'Bengaluru',
      'Karnataka',
      '100 Feet Road, Indiranagar',
      '560038',
    );
    const bomVenue = await ensureVenue(
      'Mehboob Studio Courtyard',
      'Mumbai',
      'Maharashtra',
      'Hill Road, Bandra West',
      '400050',
    );

    async function ensureEvent(input: {
      slug: string;
      title: string;
      summary: string;
      description: string;
      format: 'in_person' | 'online' | 'hybrid';
      venueId?: string;
      startsAt: Date;
      endsAt: Date;
    }) {
      const [existing] = await db
        .select()
        .from(events)
        .where(
          and(eq(events.organizerId, org!.id), eq(events.slug, input.slug)),
        )
        .limit(1);
      if (existing) return existing;

      const [created] = await db
        .insert(events)
        .values({
          organizerId: org!.id,
          createdBy: organizerUser.id,
          venueId: input.venueId ?? null,
          title: input.title,
          slug: input.slug,
          summary: input.summary,
          description: input.description,
          format: input.format,
          visibility: 'public',
          status: 'published',
          timezone: 'Asia/Kolkata',
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          publishedAt: now,
        })
        .returning();
      return created!;
    }

    const indieEvent = await ensureEvent({
      slug: DEMO_EVENT_SLUGS[0],
      title: 'Bengaluru Indie Night (Demo)',
      summary:
        'Live indie rock, synth-pop, and acoustic sets in Indiranagar.',
      description:
        'Demo in-person concert with Free, Paid, and Sold-Out ticket tiers for testing discovery, checkout, QR wallet, and gate check-in.',
      format: 'in_person',
      venueId: blrVenue.id,
      startsAt: futureDate(7, 13),
      endsAt: futureDate(7, 17),
    });

    const buildersEvent = await ensureEvent({
      slug: DEMO_EVENT_SLUGS[1],
      title: 'Full-Stack & AI Builders Meetup (Demo)',
      summary: 'Hands-on architecture talks in Bandra + live stream.',
      description:
        'Demo hybrid meetup supporting both in-person workshop passes and free general admission.',
      format: 'hybrid',
      venueId: bomVenue.id,
      startsAt: futureDate(14, 11),
      endsAt: futureDate(14, 15),
    });

    const onlineEvent = await ensureEvent({
      slug: DEMO_EVENT_SLUGS[2],
      title: 'Remote Product Design Jam (Demo)',
      summary: 'Interactive 2-hour virtual design systems clinic.',
      description:
        'Demo online-only event for testing instant free RSVP ticket issuance.',
      format: 'online',
      startsAt: futureDate(21, 14),
      endsAt: futureDate(21, 16),
    });

    async function ensureTier(input: {
      eventId: string;
      name: string;
      description: string;
      priceInPaise: number;
      quantity: number;
      quantitySold?: number;
      status?: 'active' | 'sold_out';
    }) {
      const [existing] = await db
        .select()
        .from(ticketTypes)
        .where(
          and(
            eq(ticketTypes.eventId, input.eventId),
            eq(ticketTypes.name, input.name),
          ),
        )
        .limit(1);
      if (existing) return existing;

      const [created] = await db
        .insert(ticketTypes)
        .values({
          eventId: input.eventId,
          name: input.name,
          description: input.description,
          priceInPaise: input.priceInPaise,
          quantity: input.quantity,
          quantitySold: input.quantitySold ?? 0,
          quantityReserved: 0,
          minPerOrder: 1,
          maxPerOrder: 5,
          status: input.status ?? 'active',
        })
        .returning();
      return created!;
    }

    const earlyBirdTier = await ensureTier({
      eventId: indieEvent.id,
      name: 'Early Bird Pass',
      description: 'General standing access to the main stage.',
      priceInPaise: 49900,
      quantity: 100,
      quantitySold: 1,
    });

    await ensureTier({
      eventId: indieEvent.id,
      name: 'VIP Backstage',
      description: 'Priority entry + artist lounge access.',
      priceInPaise: 149900,
      quantity: 30,
    });

    await ensureTier({
      eventId: indieEvent.id,
      name: 'Community RSVP',
      description: 'Complimentary community pass.',
      priceInPaise: 0,
      quantity: 50,
    });

    await ensureTier({
      eventId: indieEvent.id,
      name: 'Front Row Pit',
      description: 'Sold-out front row tier for waitlist/sold-out testing.',
      priceInPaise: 199900,
      quantity: 2,
      quantitySold: 2,
      status: 'sold_out',
    });

    await ensureTier({
      eventId: buildersEvent.id,
      name: 'General Admission',
      description: 'Free meetup & livestream entry.',
      priceInPaise: 0,
      quantity: 200,
    });

    await ensureTier({
      eventId: buildersEvent.id,
      name: 'Workshop Pass',
      description: 'In-person hands-on lab seat.',
      priceInPaise: 79900,
      quantity: 60,
    });

    await ensureTier({
      eventId: onlineEvent.id,
      name: 'Live Stream Pass',
      description: 'Free virtual session pass.',
      priceInPaise: 0,
      quantity: 500,
    });

    const [existingBooking] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.bookingReference, DEMO_BOOKING_REF))
      .limit(1);

    if (!existingBooking) {
      const [booking] = await db
        .insert(bookings)
        .values({
          bookingReference: DEMO_BOOKING_REF,
          userId: attendeeUser.id,
          eventId: indieEvent.id,
          status: 'confirmed',
          subtotalInPaise: earlyBirdTier.priceInPaise,
          totalInPaise: earlyBirdTier.priceInPaise,
          currency: 'INR',
        })
        .returning();

      const [item] = await db
        .insert(bookingItems)
        .values({
          bookingId: booking!.id,
          ticketTypeId: earlyBirdTier.id,
          quantity: 1,
          unitPriceInPaise: earlyBirdTier.priceInPaise,
          totalPriceInPaise: earlyBirdTier.priceInPaise,
        })
        .returning();

      await db
        .insert(tickets)
        .values({
          bookingId: booking!.id,
          bookingItemId: item!.id,
          eventId: indieEvent.id,
          ticketTypeId: earlyBirdTier.id,
          userId: attendeeUser.id,
          ticketCode: DEMO_TICKET_CODE,
          qrToken: DEMO_QR_TOKEN,
          status: 'valid',
        })
        .onConflictDoNothing();
    }

    console.log('Demo seed completed!');
    console.log(`Organizer login: ${DEMO_USERS.organizer.email} / ${DEMO_PASSWORD}`);
    console.log(`Attendee login:  ${DEMO_USERS.attendee.email} / ${DEMO_PASSWORD}`);
    console.log(`Attendee 2:      ${DEMO_USERS.secondAttendee.email} / ${DEMO_PASSWORD}`);
  } finally {
    await conn.client.end();
  }
}

async function main(): Promise<void> {
  loadRootEnvIfNeeded();
  const args = new Set(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const allowProd =
    process.env.ALLOW_DEMO_SEED === 'true' || args.has('--force');
  if (nodeEnv === 'production' && !allowProd) {
    throw new Error(
      'Refusing to run demo seed in production without --force or ALLOW_DEMO_SEED=true',
    );
  }

  if (args.has('--clean')) {
    await cleanDemoData(databaseUrl);
  } else {
    await seedDemoData(databaseUrl);
  }
}

await main();
