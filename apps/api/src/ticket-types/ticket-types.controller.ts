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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RequireOrganizerRoles } from '../organizers/decorators/require-organizer-roles.decorator.js';
import { OrganizerRoleGuard } from '../organizers/guards/organizer-role.guard.js';
import { CreateTicketTypeDto } from './dto/create-ticket-type.dto.js';
import { UpdateTicketTypeDto } from './dto/update-ticket-type.dto.js';
import { TicketTypesService } from './ticket-types.service.js';

@Controller('organizers/:organizerId/events/:eventId/ticket-types')
@UseGuards(JwtAuthGuard, OrganizerRoleGuard)
export class TicketTypesController {
  constructor(private readonly ticketTypesService: TicketTypesService) {}

  @Post()
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
    @Body() dto: CreateTicketTypeDto,
  ) {
    const ticketType = await this.ticketTypesService.create(
      organizerId,
      eventId,
      dto,
    );
    return { ticketType };
  }

  @Get()
  async list(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
  ) {
    const list = await this.ticketTypesService.listForEvent(
      organizerId,
      eventId,
    );
    return { ticketTypes: list };
  }

  @Patch(':ticketTypeId')
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  async update(
    @Param('organizerId') organizerId: string,
    @Param('eventId') eventId: string,
    @Param('ticketTypeId') ticketTypeId: string,
    @Body() dto: UpdateTicketTypeDto,
  ) {
    const ticketType = await this.ticketTypesService.update(
      organizerId,
      eventId,
      ticketTypeId,
      dto,
    );
    return { ticketType };
  }
}
