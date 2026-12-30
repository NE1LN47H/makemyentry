import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { TicketTypesModule } from '../ticket-types/ticket-types.module.js';
import { TicketsModule } from '../tickets/tickets.module.js';
import { WaitlistModule } from '../waitlist/waitlist.module.js';
import { PAYMENT_GATEWAY } from './payment-gateway.interface.js';
import {
  PaymentsController,
  WebhooksController,
} from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { RazorpayGatewayService } from './razorpay-gateway.service.js';

@Module({
  imports: [
    AuthModule,
    BookingsModule,
    TicketTypesModule,
    TicketsModule,
    WaitlistModule,
  ],
  controllers: [PaymentsController, WebhooksController],
  providers: [
    PaymentsService,
    {
      provide: PAYMENT_GATEWAY,
      useClass: RazorpayGatewayService,
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
