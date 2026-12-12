import { Injectable, NotFoundException } from '@nestjs/common';
import { venues } from '@makemyentry/database';
import { and, desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { CreateVenueDto } from './dto/create-venue.dto.js';
import type { UpdateVenueDto } from './dto/update-venue.dto.js';

@Injectable()
export class VenuesService {
  constructor(private readonly databaseService: DatabaseService) {}

  async create(organizerId: string, dto: CreateVenueDto) {
    const [created] = await this.databaseService.db
      .insert(venues)
      .values({
        organizerId,
        name: dto.name.trim(),
        description: dto.description ?? null,
        addressLine1: dto.addressLine1 ?? null,
        addressLine2: dto.addressLine2 ?? null,
        city: dto.city ?? null,
        state: dto.state ?? null,
        postalCode: dto.postalCode ?? null,
        countryCode: dto.countryCode ?? 'IN',
      })
      .returning();

    return created;
  }

  async listForOrganizer(organizerId: string) {
    return this.databaseService.db
      .select()
      .from(venues)
      .where(eq(venues.organizerId, organizerId))
      .orderBy(desc(venues.createdAt));
  }

  async getForOrganizer(organizerId: string, venueId: string) {
    const [venue] = await this.databaseService.db
      .select()
      .from(venues)
      .where(
        and(eq(venues.id, venueId), eq(venues.organizerId, organizerId)),
      )
      .limit(1);

    if (!venue) {
      throw new NotFoundException('Venue not found');
    }

    return venue;
  }

  async updateForOrganizer(
    organizerId: string,
    venueId: string,
    dto: UpdateVenueDto,
  ) {
    const updates: Partial<typeof venues.$inferInsert> = {};
    if (dto.name !== undefined) updates.name = dto.name.trim();
    if (dto.description !== undefined) updates.description = dto.description;
    if (dto.addressLine1 !== undefined) updates.addressLine1 = dto.addressLine1;
    if (dto.addressLine2 !== undefined) updates.addressLine2 = dto.addressLine2;
    if (dto.city !== undefined) updates.city = dto.city;
    if (dto.state !== undefined) updates.state = dto.state;
    if (dto.postalCode !== undefined) updates.postalCode = dto.postalCode;
    if (dto.countryCode !== undefined) updates.countryCode = dto.countryCode;

    if (Object.keys(updates).length === 0) {
      return this.getForOrganizer(organizerId, venueId);
    }

    const [updated] = await this.databaseService.db
      .update(venues)
      .set(updates)
      .where(
        and(eq(venues.id, venueId), eq(venues.organizerId, organizerId)),
      )
      .returning();

    if (!updated) {
      throw new NotFoundException('Venue not found');
    }

    return updated;
  }
}
