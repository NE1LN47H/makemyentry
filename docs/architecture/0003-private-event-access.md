# ADR-0003: Private Event Access Policy

- **Status:** Accepted
- **Date:** 2026-12-12
- **Story:** #48

## Context
MakeMyEntry supports `public` and `private` event visibility (`events.visibility`). Private events must not appear in public discovery (`GET /api/v1/events`).

## Decision
1. **Access Code Required:** Private events require an organizer-issued access code to view event details and create bookings.
2. **Storage:** Store a hash of the access code (`access_code_hash`) on `events` when `visibility = 'private'` (never store or return plaintext access codes in public responses).
3. **Verification:** Public detail (`GET /api/v1/events/:eventId`) and booking creation (`POST /api/v1/bookings`) verify the supplied access code (`X-Event-Access-Code` header or query/body parameter) for private events, returning `403`/`404` when missing or invalid.
