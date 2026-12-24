import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { WaitlistService } from './waitlist.service.js';

@Controller('waitlist')
@UseGuards(JwtAuthGuard)
export class WaitlistController {
  constructor(private readonly waitlistService: WaitlistService) {}

  @Get('me')
  async listMine(@CurrentUser() currentUser: AuthenticatedUser) {
    const entries = await this.waitlistService.listForUser(currentUser.userId);
    return { entries };
  }
}
