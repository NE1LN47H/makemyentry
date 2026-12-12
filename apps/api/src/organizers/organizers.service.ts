import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  organizerInvitations,
  organizerMembers,
  organizers,
  users,
  type OrganizerRole,
} from '@makemyentry/database';
import { and, eq, isNull } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { hashOpaqueToken } from '../auth/auth.constants.js';
import { DatabaseService } from '../database/database.service.js';
import {
  EMAIL_SENDER,
  type EmailSender,
} from '../notifications/email-sender.interface.js';
import type { CreateOrganizerDto } from './dto/create-organizer.dto.js';
import type { InvitableRole } from './dto/invite-member.dto.js';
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

export interface OrganizerMemberDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: OrganizerRole;
  createdAt: Date;
}

export interface OrganizerInvitationDto {
  id: string;
  organizerId: string;
  email: string;
  role: InvitableRole;
  expiresAt: Date;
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
  private readonly logger = new Logger(OrganizersService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
  ) {}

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

  async listMembers(organizerId: string): Promise<OrganizerMemberDto[]> {
    const rows = await this.databaseService.db
      .select({
        id: organizerMembers.id,
        userId: organizerMembers.userId,
        name: users.name,
        email: users.email,
        role: organizerMembers.role,
        createdAt: organizerMembers.createdAt,
      })
      .from(organizerMembers)
      .innerJoin(users, eq(organizerMembers.userId, users.id))
      .where(eq(organizerMembers.organizerId, organizerId));

    return rows.map((row) => ({
      ...row,
      role: row.role as OrganizerRole,
    }));
  }

  async inviteMember(
    organizerId: string,
    actorUserId: string,
    actorRole: OrganizerRole,
    email: string,
    role: InvitableRole,
  ): Promise<OrganizerInvitationDto> {
    if (role === 'admin' && actorRole !== 'owner') {
      throw new ForbiddenException('Only the owner can invite an admin');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [org] = await this.databaseService.db
      .select({ name: organizers.name })
      .from(organizers)
      .where(eq(organizers.id, organizerId))
      .limit(1);

    if (!org) {
      throw new NotFoundException('Organizer not found');
    }

    const [invitation] = await this.databaseService.db
      .insert(organizerInvitations)
      .values({
        organizerId,
        invitedBy: actorUserId,
        email: normalizedEmail,
        role,
        tokenHash,
        expiresAt,
      })
      .returning();

    const webUrl = (
      this.configService.get<string>('WEB_APP_URL') ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');
    const acceptUrl = `${webUrl}/invitations/accept?token=${encodeURIComponent(rawToken)}`;

    try {
      await this.emailSender.send({
        to: normalizedEmail,
        subject: `Invitation to join ${org.name} on MakeMyEntry`,
        html: `<p>You have been invited to join <strong>${org.name}</strong> as <strong>${role}</strong>.</p><p><a href="${acceptUrl}">Accept invitation</a></p>`,
        text: `You have been invited to join ${org.name} as ${role}. Accept: ${acceptUrl}`,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send organizer invitation email: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }

    return {
      id: invitation.id,
      organizerId: invitation.organizerId,
      email: invitation.email,
      role: invitation.role as InvitableRole,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    };
  }

  async acceptInvitation(
    userId: string,
    rawToken: string,
  ): Promise<OrganizerSummaryDto> {
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();

    const [user] = await this.databaseService.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const userEmail = user.email.trim().toLowerCase();

    return this.databaseService.db.transaction(async (tx) => {
      const [invite] = await tx
        .select()
        .from(organizerInvitations)
        .where(eq(organizerInvitations.tokenHash, tokenHash))
        .limit(1);

      if (
        !invite ||
        invite.acceptedAt !== null ||
        invite.revokedAt !== null ||
        invite.expiresAt <= now
      ) {
        throw new BadRequestException('Invalid or expired invitation token');
      }

      if (invite.email.trim().toLowerCase() !== userEmail) {
        throw new ForbiddenException(
          'This invitation was issued for a different email address',
        );
      }

      const consumed = await tx
        .update(organizerInvitations)
        .set({ acceptedAt: now })
        .where(
          and(
            eq(organizerInvitations.id, invite.id),
            isNull(organizerInvitations.acceptedAt),
          ),
        )
        .returning({ id: organizerInvitations.id });

      if (consumed.length === 0) {
        throw new BadRequestException('Invitation already accepted');
      }

      try {
        await tx.insert(organizerMembers).values({
          organizerId: invite.organizerId,
          userId: user.id,
          role: invite.role,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(
            'You are already a member of this organizer',
          );
        }
        throw error;
      }

      const [org] = await tx
        .select()
        .from(organizers)
        .where(eq(organizers.id, invite.organizerId))
        .limit(1);

      return {
        id: org.id,
        name: org.name,
        slug: org.slug,
        description: org.description,
        logoUrl: org.logoUrl,
        approvalStatus: org.approvalStatus,
        role: invite.role as OrganizerRole,
        createdAt: org.createdAt,
      };
    });
  }

  async updateMemberRole(
    organizerId: string,
    memberId: string,
    actorRole: OrganizerRole,
    nextRole: InvitableRole,
  ): Promise<OrganizerMemberDto> {
    if (nextRole === 'admin' && actorRole !== 'owner') {
      throw new ForbiddenException('Only the owner can assign the admin role');
    }

    const [target] = await this.databaseService.db
      .select()
      .from(organizerMembers)
      .where(
        and(
          eq(organizerMembers.id, memberId),
          eq(organizerMembers.organizerId, organizerId),
        ),
      )
      .limit(1);

    if (!target) {
      throw new NotFoundException('Organizer member not found');
    }

    if (target.role === 'owner') {
      throw new ForbiddenException('The organizer owner role cannot be changed');
    }

    if (target.role === 'admin' && actorRole !== 'owner') {
      throw new ForbiddenException('Only the owner can modify an admin');
    }

    await this.databaseService.db
      .update(organizerMembers)
      .set({ role: nextRole })
      .where(eq(organizerMembers.id, memberId));

    const [member] = await this.databaseService.db
      .select({
        id: organizerMembers.id,
        userId: organizerMembers.userId,
        name: users.name,
        email: users.email,
        role: organizerMembers.role,
        createdAt: organizerMembers.createdAt,
      })
      .from(organizerMembers)
      .innerJoin(users, eq(organizerMembers.userId, users.id))
      .where(eq(organizerMembers.id, memberId))
      .limit(1);

    return {
      ...member,
      role: member.role as OrganizerRole,
    };
  }

  async removeMember(
    organizerId: string,
    memberId: string,
    actorRole: OrganizerRole,
  ): Promise<void> {
    const [target] = await this.databaseService.db
      .select()
      .from(organizerMembers)
      .where(
        and(
          eq(organizerMembers.id, memberId),
          eq(organizerMembers.organizerId, organizerId),
        ),
      )
      .limit(1);

    if (!target) {
      throw new NotFoundException('Organizer member not found');
    }

    if (target.role === 'owner') {
      throw new ForbiddenException('The organizer owner cannot be removed');
    }

    if (target.role === 'admin' && actorRole !== 'owner') {
      throw new ForbiddenException('Only the owner can remove an admin');
    }

    await this.databaseService.db
      .delete(organizerMembers)
      .where(eq(organizerMembers.id, memberId));
  }
}
