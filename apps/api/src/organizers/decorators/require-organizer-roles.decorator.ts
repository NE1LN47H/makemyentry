import { SetMetadata } from '@nestjs/common';
import type { OrganizerRole } from '@makemyentry/database';

export const ORGANIZER_ROLES_KEY = 'organizer_roles';

export const RequireOrganizerRoles = (...roles: OrganizerRole[]) =>
  SetMetadata(ORGANIZER_ROLES_KEY, roles);
