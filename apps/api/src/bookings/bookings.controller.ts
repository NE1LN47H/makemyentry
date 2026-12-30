import {
  Body,
  Controller,
  Get,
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
import { BookingsService } from './bookings.service.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';

@Controller('bookings')
@UseGuards(JwtAuthGuard)
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateBookingDto,
  ) {
    const booking = await this.bookingsService.create(currentUser.userId, dto);
    return { booking };
  }

  @Get()
  async listMine(@CurrentUser() currentUser: AuthenticatedUser) {
    const list = await this.bookingsService.listForUser(currentUser.userId);
    return { bookings: list };
  }

  @Get(':bookingId')
  async getOne(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    const booking = await this.bookingsService.getForUser(
      currentUser.userId,
      bookingId,
    );
    return { booking, items: booking.items };
  }

  @Post(':bookingId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
  ) {
    const booking = await this.bookingsService.cancelForUser(
      currentUser.userId,
      bookingId,
    );
    return { booking };
  }
}
