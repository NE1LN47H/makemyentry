import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizersModule } from '../organizers/organizers.module.js';
import { EventsService } from './events.service.js';
import { OrganizerEventsController } from './organizer-events.controller.js';
import { PublicEventsController } from './public-events.controller.js';

@Module({
  imports: [AuthModule, OrganizersModule],
  controllers: [OrganizerEventsController, PublicEventsController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
