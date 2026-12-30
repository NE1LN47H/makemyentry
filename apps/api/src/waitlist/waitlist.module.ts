import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EventWaitlistController } from './event-waitlist.controller.js';
import { WaitlistController } from './waitlist.controller.js';
import { WaitlistExpiryService } from './waitlist-expiry.service.js';
import { WaitlistService } from './waitlist.service.js';

@Module({
  imports: [AuthModule],
  controllers: [EventWaitlistController, WaitlistController],
  providers: [WaitlistService, WaitlistExpiryService],
  exports: [WaitlistService, WaitlistExpiryService],
})
export class WaitlistModule {}
