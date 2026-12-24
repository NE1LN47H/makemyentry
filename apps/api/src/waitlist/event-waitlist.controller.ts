import {
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { JoinWaitlistDto } from './dto/join-waitlist.dto.js';
import { WaitlistService } from './waitlist.service.js';

@Controller('events/:eventId/ticket-types/:ticketTypeId/waitlist')
@UseGuards(JwtAuthGuard)
export class EventWaitlistController {
  constructor(private readonly waitlistService: WaitlistService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async join(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Param('ticketTypeId', new ParseUUIDPipe()) ticketTypeId: string,
    @Body() dto: JoinWaitlistDto,
    @Headers('x-event-access-code') headerAccessCode?: string,
  ) {
    const entry = await this.waitlistService.join(
      currentUser.userId,
      eventId,
      ticketTypeId,
      dto,
      headerAccessCode,
    );
    return { entry };
  }

  @Delete()
  @HttpCode(HttpStatus.OK)
  async leave(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Param('ticketTypeId', new ParseUUIDPipe()) ticketTypeId: string,
  ) {
    const entry = await this.waitlistService.leave(
      currentUser.userId,
      eventId,
      ticketTypeId,
    );
    return { entry };
  }
}
