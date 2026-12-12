# ADR-0002: Organizer Onboarding Policy

- **Status:** Accepted
- **Date:** 2026-12-12
- **Story:** #39

## Context
`plan.md` §11 leaves open whether organizer creation is open self-service or requires platform-admin approval.

## Decision
1. **Self-Service Creation:** Any authenticated user may create an organizer (`POST /api/v1/organizers`), atomically creating the organizer and an `organizer_members` row with `role = 'owner'`.
2. **Approval Gate for Publishing:** Newly created organizers start with `approvalStatus = 'pending'`. They can manage team members, venues, and draft events, but **cannot publish events** (`draft -> published`) until a platform admin approves the organizer (`approvalStatus = 'approved'`).
3. **Rejection / Suspension:** Platform admins can also `reject` or `suspend` an organizer, blocking new event publication.
