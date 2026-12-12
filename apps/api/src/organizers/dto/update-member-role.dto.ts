import { IsIn } from 'class-validator';
import { INVITABLE_ROLES, type InvitableRole } from './invite-member.dto.js';

export class UpdateMemberRoleDto {
  @IsIn(INVITABLE_ROLES)
  role: InvitableRole;
}
