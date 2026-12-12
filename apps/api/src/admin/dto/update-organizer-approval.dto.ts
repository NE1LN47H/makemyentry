import { IsIn } from 'class-validator';

export const ADMIN_APPROVAL_DECISIONS = [
  'approved',
  'rejected',
  'suspended',
] as const;
export type AdminApprovalDecision = (typeof ADMIN_APPROVAL_DECISIONS)[number];

export class UpdateOrganizerApprovalDto {
  @IsIn(ADMIN_APPROVAL_DECISIONS)
  approvalStatus: AdminApprovalDecision;
}
