import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { organizerMembers, type OrganizerRole } from '@makemyentry/database';
import { and, eq } from 'drizzle-orm';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth.guard.js';
import { DatabaseService } from '../../database/database.service.js';
import { ORGANIZER_ROLES_KEY } from '../decorators/require-organizer-roles.decorator.js';

export interface OrganizerMembershipContext {
  organizerId: string;
  role: OrganizerRole;
}

export interface OrganizerScopedRequest extends AuthenticatedRequest {
  organizerMembership?: OrganizerMembershipContext;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class OrganizerRoleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly databaseService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<OrganizerScopedRequest>();
    const userId = request.user?.userId;
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }

    const rawOrgId = request.params?.organizerId;
    const organizerId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
    if (!organizerId || !UUID_REGEX.test(organizerId)) {
      throw new BadRequestException('Valid organizerId parameter is required');
    }

    const [membership] = await this.databaseService.db
      .select({ role: organizerMembers.role })
      .from(organizerMembers)
      .where(
        and(
          eq(organizerMembers.organizerId, organizerId),
          eq(organizerMembers.userId, userId),
        ),
      )
      .limit(1);

    if (!membership) {
      throw new ForbiddenException('You do not have access to this organizer');
    }

    const role = membership.role as OrganizerRole;
    const requiredRoles = this.reflector.getAllAndOverride<OrganizerRole[]>(
      ORGANIZER_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(role)) {
        throw new ForbiddenException('Insufficient organizer permissions');
      }
    }

    request.organizerMembership = { organizerId, role };
    return true;
  }
}
