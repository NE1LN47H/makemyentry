# MakeMyEntry — Foundation Plan

> **Purpose:** Product, architecture, and implementation roadmap for the MakeMyEntry MVP.
>
> **Status:** Working baseline as of 9 December 2026. This document describes the agreed direction and the next work; it does not claim that every planned feature is implemented.

## 1. Product vision

MakeMyEntry is an event discovery, ticket booking, and event operations platform connecting attendees, event organizers, and event staff.

The first release should solve the core event lifecycle reliably:

1. An organizer creates an organization and invites team members.
2. An authorized organizer member creates and publishes an event.
3. Attendees discover an event and select a general-admission ticket type.
4. The system reserves inventory safely while checkout is in progress.
5. A successful payment is confirmed only after a verified payment-provider webhook.
6. The attendee receives a ticket with a QR code.
7. Event staff validate the ticket and check the attendee in.

Prioritize correctness, security, and a usable end-to-end flow over feature count.

## 2. MVP scope

### 2.1 In scope

- User registration, login, logout, and profile.
- Organizer creation and organizer membership.
- Organizer roles: `owner`, `admin`, `event_manager`, `staff`.
- Platform-admin authorization kept separate from organizer membership.
- Event creation, editing, publishing, cancellation, and public discovery.
- Event visibility: public and private.
- Event date/time, timezone, description, cover image, and venue details.
- General-admission ticket types (no seat maps or reserved seating).
- Free and paid ticket types.
- Multiple ticket types per event (for example Early Bird, Regular, VIP).
- Ticket quantity, per-order limits, sale windows, and active/paused state.
- Booking creation and booking items.
- Inventory reservation with atomic database operations and expiry.
- Payment attempts, initially using Razorpay for paid orders.
- Verified, idempotent payment webhook processing.
- Attendee ticket wallet / booking history.
- QR-based ticket validation and check-in.
- Basic organizer dashboard for event and booking operations.

### 2.2 Explicitly out of scope for the first MVP

Do not build these unless a later approved plan explicitly adds them:

- Reserved seating, seat maps, and seat selection.
- Group tickets and ticket transfers.
- Promo codes, discount campaigns, and loyalty/rewards.
- Waitlists.
- Reviews and social feeds.
- Subscription billing for organizers.
- Native mobile applications.
- AI recommendations or RAG features.
- Microservices, Kubernetes, or a distributed event-driven architecture.
- Separate deployments for every domain module.
- Dedicated analytics warehouse or advanced BI.

## 3. Roles and authorization model

A user can be an attendee and can also belong to multiple organizers. Do not place one global `role` field on `users` to represent every kind of access.

| Principal | Scope | Responsibilities |
|---|---|---|
| Attendee | User account | Discover events, book, pay, view tickets, request eligible cancellations |
| Owner | One organizer | Full control, including team and organization settings |
| Admin | One organizer | Manage organizer operations, events, and team as permitted |
| Event manager | One organizer | Create and manage events and ticketing |
| Staff | One organizer / assigned event | Operational access, especially check-in |
| Platform admin | Entire platform | Internal MakeMyEntry operations; separate authorization model |

Authorization must be enforced by the API on every protected operation. Hiding a button in the frontend is not authorization. Every organizer-scoped query must verify membership and permission for the requested organizer. Never trust an organizer ID supplied by a client without checking access.

## 4. Agreed technical architecture

### 4.1 Monorepo

Use one Git repository: `makemyentry`.

```text
makemyentry/
├── apps/
│   ├── web/                 # Next.js frontend
│   └── api/                 # NestJS backend
├── packages/
│   ├── database/            # Drizzle schema, client, migrations
│   ├── shared/              # Shared framework-neutral types/utilities (as needed)
│   └── validators/          # Shared Zod validation schemas (as needed)
├── docs/
│   └── architecture/        # Architecture decisions and diagrams
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── plan.md
├── antigravity.md
└── README.md
```

Only create `shared` and `validators` when a real cross-app use case exists. Avoid empty abstractions.

### 4.2 Technology choices

| Area | Choice |
|---|---|
| Language | TypeScript |
| Frontend | Next.js + React |
| Backend | NestJS |
| Backend shape | Modular monolith |
| Database | PostgreSQL on Neon |
| ORM | Drizzle ORM |
| Workspace | pnpm workspaces |
| Task orchestration | Turborepo |
| Validation | Zod where sharing is useful; Nest DTO validation at API boundary where appropriate |
| Authentication | NestJS-managed authentication; Argon2 password hashing; JWT access token plus revocable refresh-session design |
| Payments | Razorpay initially |
| Ticket QR | Cryptographically secure, opaque/signed ticket token; never encode personal data in the QR |
| Currency | INR |
| Hosting | Decide after local MVP flow is stable; do not assume every service must run on Cloudflare |

Use a modular monolith in `apps/api`. Domain modules share one API deployment and one PostgreSQL database. Do not split into microservices for the MVP.

### 4.3 Responsibility boundaries

**Next.js (`apps/web`)**
- Renders public event discovery, attendee pages, and organizer dashboard.
- Calls the NestJS API for business operations.
- Does not connect directly to PostgreSQL.
- Does not make payment-success decisions.
- Does not contain authoritative authorization logic.

**NestJS (`apps/api`)**
- Owns authentication, authorization, business rules, and API contracts.
- Validates all client input.
- Enforces organizer and event access.
- Runs booking, inventory, payment, and check-in workflows.
- Is the only application service that accesses the database.

**Database package (`packages/database`)**
- Owns Drizzle schema definitions, database client creation, and migration configuration.
- Exposes a stable package entry point.
- Does not contain HTTP or domain business logic.
- Schema changes are made here and migrated deliberately.

**Neon PostgreSQL**
- Stores application data.
- Enforces relational constraints and transactional consistency.
- Credentials are kept in environment variables and never committed.

## 5. Data model baseline

The initial relational model includes the following tables. Confirm actual migration state before assuming every table exists in a given environment.

| Table | Purpose |
|---|---|
| `users` | User identity and profile |
| `organizers` | Organizer organizations |
| `organizer_members` | User membership and organizer-scoped role |
| `events` | Event details, publication state, visibility, schedule |
| `venues` | Physical/online venue details |
| `ticket_types` | General-admission ticket products and inventory |
| `bookings` | Attendee booking and totals |
| `booking_items` | Snapshot of ticket quantities and unit prices in a booking |
| `payments` | Payment attempts and provider identifiers |

### 5.1 Important schema rules

- Use UUID primary keys.
- Store timestamps as timezone-aware UTC timestamps; retain the event's IANA timezone (for example `Asia/Kolkata`) for display and event interpretation.
- Store monetary amounts as integer paise. Example: ₹199 = `19900`.
- Use `INR` as the initial currency.
- Use foreign keys and database constraints where appropriate.
- Keep payment state separate from booking state.
- Preserve payment attempts rather than overwriting payment history.
- Use a normalized email strategy; ensure case-insensitive uniqueness before production.
- Ensure `updated_at` is actually updated by application logic or a database mechanism.
- Link events to venues with a deliberate FK or relationship; do not leave venue records disconnected from events.
- Constrain organizer membership roles to the supported values.
- Ensure only one valid owner policy is maintained per organizer.
- Add indexes for actual access patterns, especially organizer, event status/date, booking reference, user bookings, and payment provider identifiers.

### 5.2 Ticket inventory invariants

For each ticket type:

```text
available = quantity - quantity_sold - quantity_reserved
quantity >= 0
quantity_sold >= 0
quantity_reserved >= 0
quantity_sold + quantity_reserved <= quantity
```

The database already has a check constraint planned/applied for the last invariant, alongside `quantity_sold` and `quantity_reserved` columns. Verify the migration and live schema before relying on it.

Do not implement inventory as a read-then-write sequence. Reservation must be atomic in PostgreSQL, using a transaction and a conditional update or row lock so simultaneous checkouts cannot oversell.

A reservation lifecycle should:
1. Validate event/ticket sales window and order limits.
2. Atomically reserve requested quantity only if sufficient inventory remains.
3. Create a pending booking and booking items in the same transaction.
4. Set a short expiry time for unpaid reservations.
5. On verified successful payment, convert reserved quantity to sold and confirm booking atomically.
6. On failure, cancellation, or expiry, release reserved quantity exactly once.
7. Make all state transitions idempotent and safe under retries.

## 6. Booking and payment rules

- Booking and payment are separate state machines.
- Never trust a frontend redirect or client-side payment success callback as proof of payment.
- Create a provider order on the backend.
- Verify Razorpay webhook signatures using the webhook secret.
- Persist webhook event IDs or another idempotency key and reject duplicate processing.
- Validate provider order/payment IDs and amount/currency against the expected booking.
- Confirm a booking only after a valid payment-success event has been verified.
- Keep a record of failed and retried payment attempts.
- Refunds and partial refunds require explicit state and amount accounting before implementation.
- Free bookings should use a deliberate no-payment confirmation path, but must still reserve inventory safely.

## 7. Authentication and security baseline

Authentication is planned to be implemented in NestJS.

- Hash passwords with Argon2; never store plaintext passwords.
- Use short-lived access tokens.
- Use refresh sessions that can be revoked and rotated. Store only a hash of a refresh token if persisting it.
- Decide cookie vs bearer-token transport deliberately. For browser sessions, prefer secure, HttpOnly, SameSite cookies with CSRF protections appropriate to the chosen cross-origin setup.
- Keep JWT signing secrets and refresh-token secrets in environment variables.
- Validate issuer, audience, expiry, and token type as appropriate.
- Rate-limit login, registration, password-reset, and webhook endpoints.
- Avoid revealing whether an email address is registered in sensitive authentication flows.
- Validate all input at API boundaries.
- Use least-privilege authorization.
- Protect against IDOR by checking ownership/membership on every resource access.
- Do not log passwords, tokens, secrets, full payment credentials, or sensitive personal data.
- Use HTTPS in deployed environments.
- Add email verification and password reset before treating authentication as production-ready.

## 8. API module boundaries

Keep one NestJS application, divided into cohesive modules. Create modules incrementally as features are implemented.

Suggested domain modules:

```text
apps/api/src/
├── auth/
├── users/
├── organizers/
├── events/
├── venues/
├── ticket-types/
├── bookings/
├── payments/
├── tickets/
├── check-in/
├── database/
└── common/
```

Potential API route convention:

```text
/api/v1/auth/...
/api/v1/users/...
/api/v1/organizers/...
/api/v1/organizers/:organizerId/events/...
/api/v1/events/...
/api/v1/bookings/...
/api/v1/payments/...
/api/v1/tickets/...
/api/v1/check-in/...
```

Use explicit DTOs and consistent response/error formats. Avoid exposing Drizzle table objects directly as public API contracts.

## 9. Implementation phases and exit criteria

### Phase 0 — Repository and engineering foundation
- [x] pnpm workspace and Turborepo established.
- [x] Next.js app scaffolded.
- [x] NestJS app scaffolded.
- [x] Neon PostgreSQL selected and connection tested.
- [x] Drizzle package and initial schemas started.
- [x] NestJS can execute a database query through Drizzle.
- [ ] Root README, plan, and Antigravity operating instructions added.
- [ ] Build/lint/typecheck scripts verified from the root.
- [ ] CI workflow added for pull requests.

**Exit:** clean install and root build/typecheck succeed; local services start predictably; environment setup is documented.

### Phase 1 — Database and API foundation
- [ ] Review all current migrations and live database schema.
- [ ] Fix remaining schema gaps (event-to-venue relationship, role constraints, normalized email, indexes).
- [ ] Add a tested database module with connection lifecycle and graceful shutdown.
- [ ] Add API versioning, validation, error handling, logging, and health endpoints.
- [ ] Add automated database integration-test setup.

**Exit:** API connects to Neon, schema is consistent, and tests prove basic CRUD/constraints.

### Phase 2 — Authentication and user accounts
- [ ] Registration and login.
- [ ] Argon2 password hashing.
- [ ] Access and refresh session lifecycle, rotation and revocation.
- [ ] Logout and current-user endpoint.
- [ ] Email verification and password reset design/implementation.
- [ ] Authentication tests and abuse protections.

**Exit:** users can register, authenticate, refresh, log out, and access protected routes securely.

### Phase 3 — Organizers and authorization
- [ ] Organizer creation.
- [ ] Creator becomes owner atomically.
- [ ] Membership management and invitations.
- [ ] Role/permission policy.
- [ ] Organizer-scoped authorization tests.
- [ ] Platform-admin authorization separated from organizer roles.

**Exit:** multi-organizer membership works and cross-organizer access is denied.

### Phase 4 — Events and venues
- [ ] Venue CRUD and event relationship.
- [ ] Event CRUD.
- [ ] Draft/publish/cancel lifecycle.
- [ ] Public/private visibility and discovery.
- [ ] Date/time and timezone validation.
- [ ] Organizer dashboard basics.

**Exit:** authorized organizers can publish events and attendees can discover eligible public events.

### Phase 5 — Ticket types and inventory
- [ ] Ticket type CRUD.
- [ ] General-admission inventory.
- [ ] Sales windows and order limits.
- [ ] Atomic reservation service.
- [ ] Reservation expiry and release process.
- [ ] Concurrency tests proving no overselling.

**Exit:** simultaneous reservation tests never allocate more tickets than capacity.

### Phase 6 — Bookings and payments
- [ ] Booking creation and item price snapshots.
- [ ] Free booking flow.
- [ ] Razorpay order creation.
- [ ] Signature-verified webhook.
- [ ] Idempotent payment processing.
- [ ] Booking/payment reconciliation and failure handling.
- [ ] Refund workflow only after explicit rules are defined.

**Exit:** paid and free booking flows work end to end; payment retries and duplicate webhooks are safe.

### Phase 7 — Tickets and check-in
- [ ] Ticket issuance after booking confirmation.
- [ ] Secure QR payload/token.
- [ ] Ticket wallet and booking history.
- [ ] Staff permissions and event assignment.
- [ ] Ticket validation and check-in.
- [ ] Duplicate check-in behavior and audit trail.

**Exit:** valid tickets can be checked in; invalid, cancelled, refunded, or already-used tickets are handled correctly.

### Phase 8 — Frontend MVP and release readiness
- [ ] Public event discovery and event detail.
- [ ] Authentication pages.
- [ ] Checkout and booking confirmation.
- [ ] Attendee ticket wallet.
- [ ] Organizer dashboard and event management.
- [ ] Staff check-in UI.
- [ ] Accessibility, responsive behavior, security review, backups, monitoring, and deployment.
- [ ] End-to-end tests for attendee and organizer journeys.

**Exit:** a real pilot organizer can publish an event, sell tickets, and check attendees in reliably.

## 10. GitHub Flow with a permanent `develop` branch

MakeMyEntry uses a GitHub Flow–inspired workflow with a permanent `develop` integration branch. This is a deliberate project adaptation; it is not the strict, single-branch form of canonical GitHub Flow.

### Branch roles

- `main`: stable, releasable production branch. Do not commit directly.
- `develop`: shared integration branch for completed and reviewed work. It should remain buildable and testable.
- Short-lived task branches: feature, bugfix, and hotfix branches created from `develop`.

### Normal development

1. Update local `develop` from `origin/develop`.
2. Create a focused branch from `develop`, for example `feat/auth-registration`, `fix/ticket-reservation-race`, or `hotfix/payment-webhook-validation`.
3. Implement one coherent change.
4. Push the branch and open a pull request targeting `develop`.
5. Run relevant CI checks and obtain review.
6. Squash-merge the approved pull request into `develop`.
7. Delete the short-lived branch after merge.

### Release to production

1. Confirm `develop` is ready for release and all required checks pass.
2. Open a pull request from `develop` to `main`.
3. Review release notes, migrations, configuration, and deployment implications.
4. Merge only after approval and successful checks.
5. Tag the released commit when a release is actually created; do not invent or pre-create tags.

### Hotfixes

- Start hotfix branches from `develop` for normal urgent fixes.
- If production requires an emergency fix that cannot wait for `develop`, branch from `main`, open a PR to `main`, and then back-merge/cherry-pick the exact fix into `develop` so the branches do not diverge.

### Rules

- Never commit directly to `main` or `develop`.
- Keep pull requests focused and reviewable.
- Run relevant tests, lint, typecheck, and build before merging.
- Use migrations for every database schema change. Never hand-edit a production database schema as a substitute for a migration.
- Review generated SQL before applying migrations.
- Never rewrite a migration that has already been applied to a shared environment; create a forward migration.
- Do not commit `.env`, credentials, API keys, signing secrets, or real user data.
- Update this plan when a product or architecture decision changes.
- Record significant decisions in `docs/architecture/` as short ADRs.

## 11. Decisions still requiring explicit confirmation

Do not silently invent these decisions:

- Organizer onboarding: open self-service or approval/invitation required?
- Email delivery provider and verification flow.
- Exact refresh-token transport and cookie domain strategy for local/deployed frontend/API.
- Cancellation and refund policy, deadlines, and fees.
- Whether private events use invite links, access codes, or organizer-issued invitations.
- Venue model: physical, online, or both in first release.
- Event image/file storage provider.
- Hosting and production deployment topology.
- Tax/GST, invoices, and organizer payout/compliance requirements.
- Organizer payout model and settlement workflow (if MakeMyEntry collects payments on behalf of organizers).

Until these are decided, build clean extension points but do not over-engineer speculative requirements.

## 12. Definition of MVP done

The MVP is not complete merely because the pages render or the database tables exist.

A release candidate must demonstrate, with automated tests and a pilot workflow:

- An organizer can create an event and publish ticket inventory.
- An attendee can register, discover an event, and book tickets.
- Inventory cannot be oversold under concurrent requests.
- Payment success is based on verified provider evidence, not browser state.
- Duplicate webhook delivery does not duplicate confirmations or sales.
- A confirmed booking produces a valid ticket.
- Authorized staff can check in a ticket once.
- Users cannot access another organizer's private data.
- Important failures are observable and recoverable.
