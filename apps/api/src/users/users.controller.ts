import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUserDto } from '../auth/dto/auth-user.dto.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UsersService } from './users.service.js';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  async getMe(
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ user: AuthUserDto }> {
    const user = await this.usersService.getMe(currentUser.userId);
    return { user };
  }

  @Patch('me')
  async updateMe(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<{ user: AuthUserDto }> {
    const user = await this.usersService.updateMe(currentUser.userId, dto);
    return { user };
  }
}
