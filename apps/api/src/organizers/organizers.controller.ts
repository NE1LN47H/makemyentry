import {
  Body,
  Controller,
  Delete,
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
import { AcceptInvitationDto } from './dto/accept-invitation.dto.js';
import { CreateOrganizerDto } from './dto/create-organizer.dto.js';
import { InviteMemberDto } from './dto/invite-member.dto.js';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto.js';
import { UpdateOrganizerDto } from './dto/update-organizer.dto.js';
import {
  OrganizerRoleGuard,
  type OrganizerScopedRequest,
} from './guards/organizer-role.guard.js';
import {
  type OrganizerInvitationDto,
  type OrganizerMemberDto,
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

  @Post('invitations/accept')
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: AcceptInvitationDto,
  ): Promise<{ organizer: OrganizerSummaryDto }> {
    const organizer = await this.organizersService.acceptInvitation(
      currentUser.userId,
      dto.token,
    );
    return { organizer };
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

  @Get(':organizerId/members')
  @UseGuards(OrganizerRoleGuard)
  async listMembers(
    @Param('organizerId') organizerId: string,
  ): Promise<{ members: OrganizerMemberDto[] }> {
    const members = await this.organizersService.listMembers(organizerId);
    return { members };
  }

  @Post(':organizerId/invitations')
  @UseGuards(OrganizerRoleGuard)
  @RequireOrganizerRoles('owner', 'admin')
  @HttpCode(HttpStatus.CREATED)
  async inviteMember(
    @Param('organizerId') organizerId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Req() req: OrganizerScopedRequest,
    @Body() dto: InviteMemberDto,
  ): Promise<{ invitation: OrganizerInvitationDto }> {
    const invitation = await this.organizersService.inviteMember(
      organizerId,
      currentUser.userId,
      req.organizerMembership!.role,
      dto.email,
      dto.role,
    );
    return { invitation };
  }

  @Patch(':organizerId/members/:memberId')
  @UseGuards(OrganizerRoleGuard)
  @RequireOrganizerRoles('owner', 'admin')
  async updateMemberRole(
    @Param('organizerId') organizerId: string,
    @Param('memberId') memberId: string,
    @Req() req: OrganizerScopedRequest,
    @Body() dto: UpdateMemberRoleDto,
  ): Promise<{ member: OrganizerMemberDto }> {
    const member = await this.organizersService.updateMemberRole(
      organizerId,
      memberId,
      req.organizerMembership!.role,
      dto.role,
    );
    return { member };
  }

  @Delete(':organizerId/members/:memberId')
  @UseGuards(OrganizerRoleGuard)
  @RequireOrganizerRoles('owner', 'admin')
  @HttpCode(HttpStatus.OK)
  async removeMember(
    @Param('organizerId') organizerId: string,
    @Param('memberId') memberId: string,
    @Req() req: OrganizerScopedRequest,
  ): Promise<{ success: true }> {
    await this.organizersService.removeMember(
      organizerId,
      memberId,
      req.organizerMembership!.role,
    );
    return { success: true };
  }
}
