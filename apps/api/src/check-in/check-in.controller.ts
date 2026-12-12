import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequireOrganizerRoles } from '../organizers/decorators/require-organizer-roles.decorator.js';
import { OrganizerRoleGuard } from '../organizers/guards/organizer-role.guard.js';
import { CheckInService } from './check-in.service.js';
import { CheckInDto } from './dto/check-in.dto.js';

@Controller('organizers/:organizerId/events/:eventId/check-in')
@UseGuards(JwtAuthGuard, OrganizerRoleGuard)
@RequireOrganizerRoles('owner', 'admin', 'staff')
export class CheckInController {
  constructor(private readonly checkInService: CheckInService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  checkIn(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CheckInDto,
  ) {
    return this.checkInService.checkIn(organizerId, eventId, user.userId, dto);
  }

  @Get('summary')
  getSummary(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.checkInService.getSummary(organizerId, eventId);
  }

  @Get('attendees')
  async listAttendees(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query('q') q?: string,
  ) {
    const attendees = await this.checkInService.listAttendees(
      organizerId,
      eventId,
      q,
    );
    return { attendees };
  }
}
