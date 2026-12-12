import {
  Body,
  Controller,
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
import { CreateOrganizerDto } from './dto/create-organizer.dto.js';
import {
  type OrganizerSummaryDto,
  OrganizersService,
} from './organizers.service.js';

@Controller('organizers')
@UseGuards(JwtAuthGuard)
export class OrganizersController {
  constructor(private readonly organizersService: OrganizersService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateOrganizerDto,
  ): Promise<{ organizer: OrganizerSummaryDto }> {
    const organizer = await this.organizersService.create(
      currentUser.userId,
      dto,
    );
    return { organizer };
  }

  @Get()
  async listMine(
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ organizers: OrganizerSummaryDto[] }> {
    const list = await this.organizersService.listForUser(currentUser.userId);
    return { organizers: list };
  }
}
