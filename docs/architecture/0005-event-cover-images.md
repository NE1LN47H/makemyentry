# ADR 0005: Event Cover Image Strategy (MVP)

## Status
Accepted (MVP)

## Context
Events need a cover image on discovery cards and event detail pages. Introducing direct binary file uploads in MVP would require provisioning object storage (S3/R2), CDN signing, MIME/magic-byte scanning, and image resizing infrastructure.

## Decision
For MVP, organizers supply an external `coverImageUrl` when creating or updating an event:
- `CreateEventDto` and `UpdateEventDto` validate `coverImageUrl` with `@IsUrl({ protocols: ['http', 'https'], require_protocol: true })` and `@MaxLength(500)`.
- `javascript:`, `data:`, and `file:` URIs are rejected with `400 Bad Request`.
- The Next.js frontend renders validated cover images safely with a clean branded fallback when `coverImageUrl` is omitted or fails to load.

## Post-MVP Upgrade Path
Issue #84 tracks adding presigned direct-to-object-storage (S3/Cloudflare R2) uploads with content-type and size enforcement while remaining backward-compatible with `coverImageUrl`.
