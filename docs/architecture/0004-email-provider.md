# ADR-0004: Transactional Email Provider

- **Status:** Accepted
- **Date:** 2026-12-12
- **Story:** #74

## Context
Authentication (email verification, password reset), organizer invitations, and booking confirmations require transactional email delivery without coupling domain services to a specific vendor SDK.

## Decision
1. **Provider:** Use **Resend** (`RESEND_API_KEY`, `EMAIL_FROM`) for production transactional email delivery.
2. **Abstraction:** `NotificationsModule` exposes an `EmailSender` injection token/interface.
3. **Local & CI Environments:** When `RESEND_API_KEY` is unset (or `NODE_ENV=test`), bind a non-sending console/in-memory adapter so local dev and CI tests never make external network calls.
4. **Failure Isolation:** Email delivery failures during booking confirmation are logged and never roll back confirmed database/payment transactions.
