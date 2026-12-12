import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  events,
  organizers,
  ticketTypes,
  venues,
} from '@makemyentry/database';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  type SQL,
} from 'drizzle-orm';
import { hashOpaqueToken } from '../auth/auth.constants.js';
import { DatabaseService } from '../database/database.service.js';
import type { CreateEventDto } from './dto/create-event.dto.js';
import type { ListPublicEventsQueryDto } from './dto/list-public-events.query.js';
import type { UpdateEventDto } from './dto/update-event.dto.js';

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === '23505' || err.cause?.code === '23505';
}

function sanitizeEvent<T extends { accessCodeHash?: string | null }>(
  row: T,
): Omit<T, 'accessCodeHash'> & { hasAccessCode: boolean } {
  const { accessCodeHash, ...rest } = row;
  return {
    ...rest,
    hasAccessCode: Boolean(accessCodeHash),
  };
}

@Injectable()
export class EventsService {
  constructor(private readonly databaseService: DatabaseService) {}

  private async assertVenueBelongsToOrganizer(
    organizerId: string,
    venueId: string,
  ): Promise<void> {
    const [venue] = await this.databaseService.db
      .select({ id: venues.id })
      .from(venues)
      .where(
        and(eq(venues.id, venueId), eq(venues.organizerId, organizerId)),
      )
      .limit(1);

    if (!venue) {
      throw new BadRequestException(
        'Venue does not exist for this organizer',
      );
    }
  }

  private assertValidSchedule(startsAt: Date, endsAt: Date): void {
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('Invalid event start or end timestamp');
    }
    if (endsAt <= startsAt) {
      throw new BadRequestException('endsAt must be after startsAt');
    }
  }

  async createForOrganizer(
    organizerId: string,
    userId: string,
    dto: CreateEventDto,
  ) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.assertValidSchedule(startsAt, endsAt);

    if (dto.venueId) {
      await this.assertVenueBelongsToOrganizer(organizerId, dto.venueId);
    }

    const accessCodeHash = dto.accessCode
      ? hashOpaqueToken(dto.accessCode.trim())
      : null;

    try {
      const [created] = await this.databaseService.db
        .insert(events)
        .values({
          organizerId,
          createdBy: userId,
          venueId: dto.venueId ?? null,
          format: dto.format ?? 'in_person',
          title: dto.title.trim(),
          slug: dto.slug.trim().toLowerCase(),
          summary: dto.summary ?? null,
          description: dto.description ?? null,
          coverImageUrl: dto.coverImageUrl ?? null,
          status: 'draft',
          visibility: dto.visibility ?? 'public',
          accessCodeHash,
          startsAt,
          endsAt,
          timezone: dto.timezone ?? 'Asia/Kolkata',
        })
        .returning();

      return sanitizeEvent(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'An event with this slug already exists for this organizer',
        );
      }
      throw error;
    }
  }

  async listForOrganizer(organizerId: string) {
    const rows = await this.databaseService.db
      .select()
      .from(events)
      .where(eq(events.organizerId, organizerId))
      .orderBy(desc(events.startsAt));

    return rows.map(sanitizeEvent);
  }

  private async getRawForOrganizer(organizerId: string, eventId: string) {
    const [event] = await this.databaseService.db
      .select()
      .from(events)
      .where(
        and(eq(events.id, eventId), eq(events.organizerId, organizerId)),
      )
      .limit(1);

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    return event;
  }

  async getForOrganizer(organizerId: string, eventId: string) {
    const event = await this.getRawForOrganizer(organizerId, eventId);
    return sanitizeEvent(event);
  }

  async updateForOrganizer(
    organizerId: string,
    eventId: string,
    dto: UpdateEventDto,
  ) {
    const existing = await this.getRawForOrganizer(organizerId, eventId);

    const nextStartsAt = dto.startsAt
      ? new Date(dto.startsAt)
      : existing.startsAt;
    const nextEndsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
    this.assertValidSchedule(nextStartsAt, nextEndsAt);

    if (dto.venueId) {
      await this.assertVenueBelongsToOrganizer(organizerId, dto.venueId);
    }

    const updates: Partial<typeof events.$inferInsert> = {};
    if (dto.title !== undefined) updates.title = dto.title.trim();
    if (dto.summary !== undefined) updates.summary = dto.summary;
    if (dto.description !== undefined) updates.description = dto.description;
    if (dto.coverImageUrl !== undefined) {
      updates.coverImageUrl = dto.coverImageUrl;
    }
    if (dto.format !== undefined) updates.format = dto.format;
    if (dto.venueId !== undefined) updates.venueId = dto.venueId;
    if (dto.visibility !== undefined) updates.visibility = dto.visibility;
    if (dto.accessCode !== undefined) {
      updates.accessCodeHash = hashOpaqueToken(dto.accessCode.trim());
    }
    if (dto.startsAt !== undefined) updates.startsAt = nextStartsAt;
    if (dto.endsAt !== undefined) updates.endsAt = nextEndsAt;
    if (dto.timezone !== undefined) updates.timezone = dto.timezone;

    if (Object.keys(updates).length === 0) {
      return sanitizeEvent(existing);
    }

    const [updated] = await this.databaseService.db
      .update(events)
      .set(updates)
      .where(
        and(eq(events.id, eventId), eq(events.organizerId, organizerId)),
      )
      .returning();

    return sanitizeEvent(updated);
  }

  async publishForOrganizer(organizerId: string, eventId: string) {
    const [org] = await this.databaseService.db
      .select({ approvalStatus: organizers.approvalStatus })
      .from(organizers)
      .where(eq(organizers.id, organizerId))
      .limit(1);

    if (!org || org.approvalStatus !== 'approved') {
      throw new ForbiddenException(
        'Organizer must be approved before publishing events',
      );
    }

    const existing = await this.getRawForOrganizer(organizerId, eventId);
    if (existing.status !== 'draft') {
      throw new ConflictException('Only draft events can be published');
    }

    if (existing.format !== 'online' && !existing.venueId) {
      throw new BadRequestException(
        'In-person and hybrid events require a venue before publishing',
      );
    }

    if (existing.visibility === 'private' && !existing.accessCodeHash) {
      throw new BadRequestException(
        'Private events require an access code before publishing',
      );
    }

    const [published] = await this.databaseService.db
      .update(events)
      .set({
        status: 'published',
        publishedAt: new Date(),
      })
      .where(
        and(
          eq(events.id, eventId),
          eq(events.organizerId, organizerId),
          eq(events.status, 'draft'),
        ),
      )
      .returning();

    if (!published) {
      throw new ConflictException('Event state changed; could not publish');
    }

    return sanitizeEvent(published);
  }

  async cancelForOrganizer(organizerId: string, eventId: string) {
    const existing = await this.getRawForOrganizer(organizerId, eventId);

    if (existing.status === 'cancelled' || existing.status === 'completed') {
      throw new ConflictException(
        `Cannot cancel an event with status '${existing.status}'`,
      );
    }

    const [cancelled] = await this.databaseService.db
      .update(events)
      .set({ status: 'cancelled' })
      .where(
        and(eq(events.id, eventId), eq(events.organizerId, organizerId)),
      )
      .returning();

    return sanitizeEvent(cancelled);
  }

  async listPublicEvents(query: ListPublicEventsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [
      eq(events.status, 'published'),
      eq(events.visibility, 'public'),
      eq(organizers.approvalStatus, 'approved'),
    ];

    if (query.q) {
      const pattern = `%${query.q}%`;
      const searchCond = or(
        ilike(events.title, pattern),
        ilike(events.summary, pattern),
      );
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    if (query.city) {
      conditions.push(ilike(venues.city, `%${query.city}%`));
    }

    if (query.from) {
      conditions.push(gte(events.startsAt, new Date(query.from)));
    }

    if (query.to) {
      conditions.push(lte(events.startsAt, new Date(query.to)));
    }

    const rows = await this.databaseService.db
      .select({
        id: events.id,
        title: events.title,
        slug: events.slug,
        summary: events.summary,
        coverImageUrl: events.coverImageUrl,
        format: events.format,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        timezone: events.timezone,
        organizerId: organizers.id,
        organizerName: organizers.name,
        organizerSlug: organizers.slug,
        venueId: venues.id,
        venueName: venues.name,
        venueCity: venues.city,
        venueState: venues.state,
      })
      .from(events)
      .innerJoin(organizers, eq(events.organizerId, organizers.id))
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(and(...conditions))
      .orderBy(asc(events.startsAt))
      .limit(limit)
      .offset(offset);

    if (rows.length === 0) {
      return { events: [], page, limit };
    }

    const eventIds = rows.map((r) => r.id);
    const ticketRows = await this.databaseService.db
      .select({
        eventId: ticketTypes.eventId,
        priceInPaise: ticketTypes.priceInPaise,
        quantity: ticketTypes.quantity,
        quantitySold: ticketTypes.quantitySold,
        quantityReserved: ticketTypes.quantityReserved,
        status: ticketTypes.status,
      })
      .from(ticketTypes)
      .where(inArray(ticketTypes.eventId, eventIds));

    const summaryByEvent = new Map<
      string,
      { minPriceInPaise: number | null; totalAvailable: number }
    >();

    for (const t of ticketRows) {
      if (t.status !== 'active') {
        continue;
      }
      const avail = Math.max(0, t.quantity - t.quantitySold - t.quantityReserved);
      const curr = summaryByEvent.get(t.eventId) ?? {
        minPriceInPaise: null,
        totalAvailable: 0,
      };
      curr.totalAvailable += avail;
      if (
        curr.minPriceInPaise === null ||
        t.priceInPaise < curr.minPriceInPaise
      ) {
        curr.minPriceInPaise = t.priceInPaise;
      }
      summaryByEvent.set(t.eventId, curr);
    }

    return {
      events: rows.map((row) => {
        const stats = summaryByEvent.get(row.id) ?? {
          minPriceInPaise: null,
          totalAvailable: 0,
        };
        return {
          id: row.id,
          title: row.title,
          slug: row.slug,
          summary: row.summary,
          coverImageUrl: row.coverImageUrl,
          format: row.format,
          startsAt: row.startsAt,
          endsAt: row.endsAt,
          timezone: row.timezone,
          organizer: {
            id: row.organizerId,
            name: row.organizerName,
            slug: row.organizerSlug,
          },
          venue: row.venueId
            ? {
                id: row.venueId,
                name: row.venueName,
                city: row.venueCity,
                state: row.venueState,
              }
            : null,
          minPriceInPaise: stats.minPriceInPaise,
          totalAvailable: stats.totalAvailable,
        };
      }),
      page,
      limit,
    };
  }

  async getPublicEventDetail(eventId: string, accessCode?: string) {
    const [row] = await this.databaseService.db
      .select({
        event: events,
        organizer: {
          id: organizers.id,
          name: organizers.name,
          slug: organizers.slug,
          logoUrl: organizers.logoUrl,
          approvalStatus: organizers.approvalStatus,
        },
        venue: {
          id: venues.id,
          name: venues.name,
          addressLine1: venues.addressLine1,
          addressLine2: venues.addressLine2,
          city: venues.city,
          state: venues.state,
          postalCode: venues.postalCode,
          countryCode: venues.countryCode,
        },
      })
      .from(events)
      .innerJoin(organizers, eq(events.organizerId, organizers.id))
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(eq(events.id, eventId))
      .limit(1);

    if (
      !row ||
      row.event.status !== 'published' ||
      row.organizer.approvalStatus !== 'approved'
    ) {
      throw new NotFoundException('Event not found');
    }

    if (row.event.visibility === 'private') {
      const supplied = accessCode?.trim();
      if (
        !supplied ||
        !row.event.accessCodeHash ||
        hashOpaqueToken(supplied) !== row.event.accessCodeHash
      ) {
        throw new ForbiddenException('Valid event access code required');
      }
    }

    const tickets = await this.databaseService.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.eventId, row.event.id))
      .orderBy(asc(ticketTypes.priceInPaise), asc(ticketTypes.createdAt));

    const safeEvent = sanitizeEvent(row.event);

    return {
      ...safeEvent,
      organizer: {
        id: row.organizer.id,
        name: row.organizer.name,
        slug: row.organizer.slug,
        logoUrl: row.organizer.logoUrl,
      },
      venue: row.venue?.id ? row.venue : null,
      ticketTypes: tickets.map((t) => ({
        id: t.id,
        eventId: t.eventId,
        name: t.name,
        description: t.description,
        priceInPaise: t.priceInPaise,
        currency: 'INR',
        quantity: t.quantity,
        quantityReserved: t.quantityReserved,
        quantitySold: t.quantitySold,
        available: Math.max(0, t.quantity - t.quantitySold - t.quantityReserved),
        minPerOrder: t.minPerOrder,
        maxPerOrder: t.maxPerOrder,
        salesStartAt: t.salesStartAt,
        salesEndAt: t.salesEndAt,
        status: t.status,
      })),
    };
  }
}
