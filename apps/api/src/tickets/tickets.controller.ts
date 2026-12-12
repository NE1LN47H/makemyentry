import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { TicketsService } from './tickets.service.js';

@Controller('tickets')
@UseGuards(JwtAuthGuard)
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Get()
  async listMyTickets(@CurrentUser() user: AuthenticatedUser) {
    const tickets = await this.ticketsService.listForUser(user.userId);
    return { tickets };
  }

  @Get(':ticketId')
  async getMyTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    const ticket = await this.ticketsService.getForUser(user.userId, ticketId);
    return { ticket };
  }
}
