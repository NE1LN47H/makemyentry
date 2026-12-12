import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  organizerMembers,
  organizers,
  type OrganizerRole,
} from '@makemyentry/database';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { CreateOrganizerDto } from './dto/create-organizer.dto.js';
import type { UpdateOrganizerDto } from './dto/update-organizer.dto.js';

export interface OrganizerSummaryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  approvalStatus: 'pending' | 'approved' | 'rejected' | 'suspended';
  role: OrganizerRole;
  createdAt: Date;
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === '23505' || err.cause?.code === '23505';
}

@Injectable()
export class OrganizersService {
  constructor(private readonly databaseService: DatabaseService) {}

  async create(
    userId: string,
    dto: CreateOrganizerDto,
  ): Promise<OrganizerSummaryDto> {
    try {
      return await this.databaseService.db.transaction(async (tx) => {
        const [org] = await tx
          .insert(organizers)
          .values({
            name: dto.name.trim(),
            slug: dto.slug.trim().toLowerCase(),
            description: dto.description ?? null,
            logoUrl: dto.logoUrl ?? null,
            approvalStatus: 'pending',
            createdBy: userId,
          })
          .returning();

        await tx.insert(organizerMembers).values({
          organizerId: org.id,
          userId,
          role: 'owner',
        });

        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          description: org.description,
          logoUrl: org.logoUrl,
          approvalStatus: org.approvalStatus,
          role: 'owner',
          createdAt: org.createdAt,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Organizer slug is already taken');
      }
      throw error;
    }
  }

  async listForUser(userId: string): Promise<OrganizerSummaryDto[]> {
    const rows = await this.databaseService.db
      .select({
        id: organizers.id,
        name: organizers.name,
        slug: organizers.slug,
        description: organizers.description,
        logoUrl: organizers.logoUrl,
        approvalStatus: organizers.approvalStatus,
        role: organizerMembers.role,
        createdAt: organizers.createdAt,
      })
      .from(organizerMembers)
      .innerJoin(organizers, eq(organizerMembers.organizerId, organizers.id))
      .where(eq(organizerMembers.userId, userId));

    return rows.map((row) => ({
      ...row,
      role: row.role as OrganizerRole,
    }));
  }

  async getById(
    organizerId: string,
    role: OrganizerRole,
  ): Promise<OrganizerSummaryDto> {
    const [org] = await this.databaseService.db
      .select()
      .from(organizers)
      .where(eq(organizers.id, organizerId))
      .limit(1);

    if (!org) {
      throw new NotFoundException('Organizer not found');
    }

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      description: org.description,
      logoUrl: org.logoUrl,
      approvalStatus: org.approvalStatus,
      role,
      createdAt: org.createdAt,
    };
  }

  async updateById(
    organizerId: string,
    role: OrganizerRole,
    dto: UpdateOrganizerDto,
  ): Promise<OrganizerSummaryDto> {
    const updates: {
      name?: string;
      description?: string;
      logoUrl?: string;
    } = {};

    if (dto.name !== undefined) {
      updates.name = dto.name.trim();
    }
    if (dto.description !== undefined) {
      updates.description = dto.description;
    }
    if (dto.logoUrl !== undefined) {
      updates.logoUrl = dto.logoUrl;
    }

    if (Object.keys(updates).length === 0) {
      return this.getById(organizerId, role);
    }

    const [updated] = await this.databaseService.db
      .update(organizers)
      .set(updates)
      .where(eq(organizers.id, organizerId))
      .returning();

    if (!updated) {
      throw new NotFoundException('Organizer not found');
    }

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      logoUrl: updated.logoUrl,
      approvalStatus: updated.approvalStatus,
      role,
      createdAt: updated.createdAt,
    };
  }
}
