import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AdminService } from './admin.service.js';
import { UpdateOrganizerApprovalDto } from './dto/update-organizer-approval.dto.js';
import { PlatformAdminGuard } from './guards/platform-admin.guard.js';

@Controller('admin')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('organizers')
  async listOrganizers(
    @Query('status')
    status?: 'pending' | 'approved' | 'rejected' | 'suspended',
  ) {
    const list = await this.adminService.listOrganizers(status);
    return { organizers: list };
  }

  @Patch('organizers/:organizerId/approval')
  async updateOrganizerApproval(
    @Param('organizerId') organizerId: string,
    @Body() dto: UpdateOrganizerApprovalDto,
  ) {
    const organizer = await this.adminService.updateOrganizerApproval(
      organizerId,
      dto.approvalStatus,
    );
    return { organizer };
  }
}
