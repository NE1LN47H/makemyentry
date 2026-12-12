import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { events, organizers, venues } from '@makemyentry/database';
import { and, desc, eq } from 'drizzle-orm';
import { hashOpaqueToken } from '../auth/auth.constants.js';
import { DatabaseService } from '../database/database.service.js';
import type { CreateEventDto } from './dto/create-event.dto.js';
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
}
