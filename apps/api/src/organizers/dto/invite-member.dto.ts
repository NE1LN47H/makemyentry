import { Transform } from 'class-transformer';
import { IsEmail, IsIn, MaxLength } from 'class-validator';

export const INVITABLE_ROLES = ['admin', 'event_manager', 'staff'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export class InviteMemberDto {
  @IsEmail()
  @MaxLength(255)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsIn(INVITABLE_ROLES)
  role: InvitableRole;
}
