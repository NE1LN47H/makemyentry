import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequireOrganizerRoles } from './decorators/require-organizer-roles.decorator.js';
import { CreateOrganizerDto } from './dto/create-organizer.dto.js';
import { UpdateOrganizerDto } from './dto/update-organizer.dto.js';
import {
  OrganizerRoleGuard,
  type OrganizerScopedRequest,
} from './guards/organizer-role.guard.js';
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

  @Get(':organizerId')
  @UseGuards(OrganizerRoleGuard)
  async getOne(
    @Param('organizerId') organizerId: string,
    @Req() req: OrganizerScopedRequest,
  ): Promise<{ organizer: OrganizerSummaryDto }> {
    const organizer = await this.organizersService.getById(
      organizerId,
      req.organizerMembership!.role,
    );
    return { organizer };
  }

  @Patch(':organizerId')
  @UseGuards(OrganizerRoleGuard)
  @RequireOrganizerRoles('owner', 'admin')
  async updateOne(
    @Param('organizerId') organizerId: string,
    @Req() req: OrganizerScopedRequest,
    @Body() dto: UpdateOrganizerDto,
  ): Promise<{ organizer: OrganizerSummaryDto }> {
    const organizer = await this.organizersService.updateById(
      organizerId,
      req.organizerMembership!.role,
      dto,
    );
    return { organizer };
  }
}
