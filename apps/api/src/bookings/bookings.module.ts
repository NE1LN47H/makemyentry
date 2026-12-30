import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { TicketTypesModule } from '../ticket-types/ticket-types.module.js';
import { TicketsModule } from '../tickets/tickets.module.js';
import { WaitlistModule } from '../waitlist/waitlist.module.js';
import { BookingExpiryService } from './booking-expiry.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

@Module({
  imports: [AuthModule, TicketTypesModule, TicketsModule, WaitlistModule],
  controllers: [BookingsController],
  providers: [BookingsService, BookingExpiryService],
  exports: [BookingsService, BookingExpiryService],
})
export class BookingsModule {}
