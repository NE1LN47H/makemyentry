import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizersModule } from '../organizers/organizers.module.js';
import { InventoryService } from './inventory.service.js';
import { TicketTypesController } from './ticket-types.controller.js';
import { TicketTypesService } from './ticket-types.service.js';

@Module({
  imports: [AuthModule, OrganizersModule],
  controllers: [TicketTypesController],
  providers: [TicketTypesService, InventoryService],
  exports: [TicketTypesService, InventoryService],
})
export class TicketTypesModule {}
