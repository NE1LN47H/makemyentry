import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizerRoleGuard } from './guards/organizer-role.guard.js';
import { OrganizersController } from './organizers.controller.js';
import { OrganizersService } from './organizers.service.js';

@Module({
  imports: [AuthModule],
  controllers: [OrganizersController],
  providers: [OrganizersService, OrganizerRoleGuard],
  exports: [OrganizersService, OrganizerRoleGuard],
})
export class OrganizersModule {}
