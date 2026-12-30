import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RegisterPushTokenDto } from './dto/register-push-token.dto.js';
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

  @Get('notifications')
  async listNotifications(@CurrentUser() currentUser: AuthenticatedUser) {
    const notifications = await this.waitlistService.listNotificationsForUser(
      currentUser.userId,
    );
    return { notifications };
  }

  @Post('push-token')
  @HttpCode(HttpStatus.OK)
  async registerPushToken(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: RegisterPushTokenDto,
  ) {
    const token = await this.waitlistService.registerPushToken(
      currentUser.userId,
      dto.expoPushToken,
      dto.platform,
    );
    return { token };
  }

  @Delete('push-token')
  @HttpCode(HttpStatus.OK)
  async removePushToken(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: RegisterPushTokenDto,
  ) {
    return this.waitlistService.removePushToken(
      currentUser.userId,
      dto.expoPushToken,
    );
  }
}
