import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RequireOrganizerRoles } from '../organizers/decorators/require-organizer-roles.decorator.js';
import { OrganizerRoleGuard } from '../organizers/guards/organizer-role.guard.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { EventsService } from './events.service.js';

@Controller('organizers/:organizerId/events')
@UseGuards(JwtAuthGuard, OrganizerRoleGuard)
export class OrganizerEventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post()
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('organizerId') organizerId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateEventDto,
  ) {
    const event = await this.eventsService.createForOrganizer(
      organizerId,
      currentUser.userId,
      dto,
    );
    return { event };
  }

  @Get()
  async list(@Param('organizerId') organizerId: string) {
    const list = await this.eventsService.listForOrganizer(organizerId);
    return { events: list };
  }

  @Get(':eventId')
  async getOne(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
  ) {
    const event = await this.eventsService.getForOrganizer(organizerId, eventId);
    return { event };
  }

  @Patch(':eventId')
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  async updateOne(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    const event = await this.eventsService.updateForOrganizer(
      organizerId,
      eventId,
      dto,
    );
    return { event };
  }

  @Post(':eventId/publish')
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  @HttpCode(HttpStatus.OK)
  async publish(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
  ) {
    const event = await this.eventsService.publishForOrganizer(
      organizerId,
      eventId,
    );
    return { event };
  }

  @Post(':eventId/cancel')
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
  ) {
    const event = await this.eventsService.cancelForOrganizer(
      organizerId,
      eventId,
    );
    return { event };
  }
}
