# ADR-0001: Authentication Token Transport and CSRF Strategy

- **Status:** Accepted
- **Date:** 2026-12-12
- **Story:** #34

## Context
MakeMyEntry uses a Next.js frontend (`apps/web`) communicating with a NestJS API (`apps/api`) over HTTP (`/api/v1`). We need a secure access/refresh session model that supports rotation, revocation, and local/production cross-origin setups.

## Decision
1. **Access Token:** Short-lived JWT (15 minutes) returned in JSON response and held **in memory** by the frontend client (never persisted in `localStorage` or `sessionStorage`), sent via `Authorization: Bearer <token>`.
2. **Refresh Token:** Opaque cryptographically random token sent in an `HttpOnly`, `SameSite=Lax`, `Secure` (when `NODE_ENV=production`) cookie scoped to `/api/v1/auth`.
3. **Persistence:** Only the SHA-256 hash of the refresh token is stored in `refresh_sessions` (`token_hash`).
4. **Rotation & Reuse Detection:** Every `/api/v1/auth/refresh` rotates the refresh session atomically. Reusing an already-revoked refresh token revokes the session family.
5. **CSRF Protection:** Cookie-authenticated endpoints (`/api/v1/auth/refresh` and `/api/v1/auth/logout`) validate `Origin`/`Referer` against configured `CORS_ORIGIN` in addition to `SameSite=Lax`.
