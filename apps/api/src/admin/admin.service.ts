import { Injectable, NotFoundException } from '@nestjs/common';
import { organizers } from '@makemyentry/database';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { AdminApprovalDecision } from './dto/update-organizer-approval.dto.js';

@Injectable()
export class AdminService {
  constructor(private readonly databaseService: DatabaseService) {}

  async listOrganizers(
    approvalStatus?: 'pending' | 'approved' | 'rejected' | 'suspended',
  ) {
    const query = this.databaseService.db
      .select({
        id: organizers.id,
        name: organizers.name,
        slug: organizers.slug,
        approvalStatus: organizers.approvalStatus,
        createdBy: organizers.createdBy,
        createdAt: organizers.createdAt,
      })
      .from(organizers)
      .orderBy(desc(organizers.createdAt));

    if (approvalStatus) {
      return query.where(eq(organizers.approvalStatus, approvalStatus));
    }

    return query;
  }

  async updateOrganizerApproval(
    organizerId: string,
    approvalStatus: AdminApprovalDecision,
  ) {
    const [updated] = await this.databaseService.db
      .update(organizers)
      .set({ approvalStatus })
      .where(eq(organizers.id, organizerId))
      .returning({
        id: organizers.id,
        name: organizers.name,
        slug: organizers.slug,
        approvalStatus: organizers.approvalStatus,
        updatedAt: organizers.updatedAt,
      });

    if (!updated) {
      throw new NotFoundException('Organizer not found');
    }

    return updated;
  }
}
