import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizersModule } from '../organizers/organizers.module.js';
import { CheckInController } from './check-in.controller.js';
import { CheckInService } from './check-in.service.js';

@Module({
  imports: [AuthModule, OrganizersModule],
  controllers: [CheckInController],
  providers: [CheckInService],
  exports: [CheckInService],
})
export class CheckInModule {}
