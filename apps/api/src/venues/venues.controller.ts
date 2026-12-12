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
import { CreateVenueDto } from './dto/create-venue.dto.js';
import { UpdateVenueDto } from './dto/update-venue.dto.js';
import { VenuesService } from './venues.service.js';

@Controller('organizers/:organizerId/venues')
@UseGuards(JwtAuthGuard, OrganizerRoleGuard)
export class VenuesController {
  constructor(private readonly venuesService: VenuesService) {}

  @Post()
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('organizerId') organizerId: string,
    @Body() dto: CreateVenueDto,
  ) {
    const venue = await this.venuesService.create(organizerId, dto);
    return { venue };
  }

  @Get()
  async list(@Param('organizerId') organizerId: string) {
    const list = await this.venuesService.listForOrganizer(organizerId);
    return { venues: list };
  }

  @Get(':venueId')
  async getOne(
    @Param('organizerId') organizerId: string,
    @Param('venueId') venueId: string,
  ) {
    const venue = await this.venuesService.getForOrganizer(organizerId, venueId);
    return { venue };
  }

  @Patch(':venueId')
  @RequireOrganizerRoles('owner', 'admin', 'event_manager')
  async updateOne(
    @Param('organizerId') organizerId: string,
    @Param('venueId') venueId: string,
    @Body() dto: UpdateVenueDto,
  ) {
    const venue = await this.venuesService.updateForOrganizer(
      organizerId,
      venueId,
      dto,
    );
    return { venue };
  }
}
