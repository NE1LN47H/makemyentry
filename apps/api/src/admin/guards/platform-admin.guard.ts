import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { platformAdmins } from '@makemyentry/database';
import { and, eq } from 'drizzle-orm';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth.guard.js';
import { DatabaseService } from '../../database/database.service.js';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly databaseService: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.user?.userId;

    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }

    const [admin] = await this.databaseService.db
      .select({ id: platformAdmins.id })
      .from(platformAdmins)
      .where(
        and(
          eq(platformAdmins.userId, userId),
          eq(platformAdmins.isActive, true),
        ),
      )
      .limit(1);

    if (!admin) {
      throw new ForbiddenException('Platform administrator access required');
    }

    return true;
  }
}
