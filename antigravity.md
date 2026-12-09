# MakeMyEntry — Antigravity Project Operating Instructions

> **Role:** Use this file as the persistent project brief and engineering guardrail for all future Antigravity exploration, planning, review, and implementation work.
>
> **Primary reference:** `plan.md` is the product and implementation roadmap. This file explains how to work within it.

## 1. Mission

Build MakeMyEntry as a reliable event discovery, ticket booking, and event operations SaaS for the Indian market, starting with a focused MVP.

The core journey is:

**Organizer creates event → publishes general-admission ticket types → attendee books → inventory is safely reserved → payment is verified → ticket is issued → staff checks attendee in.**

Optimize for a correct, secure, understandable modular monolith. Do not introduce complexity just because it may be useful at a much larger scale.

## 2. Required reading before work

At the start of every new task or session:

1. Read this `antigravity.md`.
2. Read `plan.md`.
3. Read the root `README.md`.
4. Inspect the actual repository tree, package manifests, current git branch/status, and relevant source files.
5. Inspect existing migrations and tests before proposing schema changes.
6. Check recent commits and current implementation before assuming a task is unfinished.

If documentation conflicts with code, report the discrepancy. Do not silently assume either one is correct. The repository's actual state must be verified.

## 3. Source of truth and decision hierarchy

Use this hierarchy:

1. Explicit, most recent user decision.
2. Approved architecture decision records in `docs/architecture/`.
3. `plan.md`.
4. This file.
5. Existing implementation, if it does not contradict an approved decision.

If two sources conflict, stop and explain the conflict. Do not quietly change architecture, product scope, or schema to resolve it.

Never claim a feature is implemented just because it appears in a plan. Mark each item as implemented, partially implemented, not implemented, or requiring verification.

## 4. Agreed architecture — do not change without approval

### Repository and stack

- One Git repository: `makemyentry`.
- Monorepo: pnpm workspaces + Turborepo.
- `apps/web`: Next.js + React + TypeScript.
- `apps/api`: NestJS + TypeScript.
- `packages/database`: PostgreSQL + Drizzle ORM schemas, client, and migrations.
- `packages/shared` and `packages/validators`: introduce only when justified by actual cross-app reuse.
- Database: Neon-hosted PostgreSQL.
- Backend: one NestJS modular monolith.
- Currency: INR; monetary values are integer paise.
- Time: store timezone-aware UTC timestamps and preserve event IANA timezone.

### Architecture boundaries

- Next.js is a client of the NestJS API. It must not connect directly to PostgreSQL.
- NestJS owns business rules, authentication, authorization, validation, and database access.
- `packages/database` owns Drizzle schema and database client/migration setup; it must not become a business-logic package.
- Do not create microservices, separate API deployments per module, Kubernetes, Redis, or a worker system for the MVP without a demonstrated requirement and explicit approval.
- Do not move the entire application to Cloudflare by default. Evaluate hosting per component when deployment is in scope.

### Domain roles

- A user may be an attendee and a member of multiple organizers.
- Organizer roles are membership-scoped: `owner`, `admin`, `event_manager`, `staff`.
- Platform admin is a separate platform-level authorization model.
- Never add a single `users.role` field to represent all roles.
- Always authorize organizer-scoped access on the server.

### Ticketing

- General admission only for MVP.
- No reserved seating, seat maps, or seat selection.
- Multiple ticket types per event are supported.
- Free and paid ticket types are supported.
- Ticket prices use integer paise.
- Inventory is `quantity`, `quantity_sold`, and `quantity_reserved`.
- Atomic reservation is mandatory. A read-then-write inventory check is not acceptable.
- Payment confirmation must come from a verified provider webhook, not a frontend callback.

## 5. Product scope guardrails

Implement the MVP described in `plan.md`.

Do not add these to MVP without approval:
- Reserved seating / seat maps.
- Ticket transfers.
- Group tickets.
- Promo codes and campaigns.
- Waitlists.
- Reviews, social features, loyalty.
- Organizer subscriptions.
- Native mobile apps.
- AI recommendations or RAG.
- Advanced analytics or data warehouse.

If a requested task appears to expand scope, explain the impact and ask for confirmation before implementing.

## 6. Engineering behavior

### Before changing code

- Inspect the relevant files and their callers.
- Check package versions and current scripts instead of guessing.
- Read existing patterns and follow them where they are sound.
- Identify affected modules, schemas, API contracts, tests, and docs.
- State assumptions and risks.
- Prefer the smallest coherent change.
- Do not overwrite files or replace scaffolding wholesale unless necessary. Preserve existing functionality.

### During implementation

- Work incrementally, in small reviewable steps.
- Use TypeScript strict typing; avoid `any` unless justified.
- Keep modules cohesive and dependencies flowing inward through clear interfaces.
- Keep controllers thin. Put business logic in services/use-cases.
- Use DTOs for request validation and explicit response shapes.
- Do not expose raw database records as public API contracts.
- Use transactions for multi-row business operations.
- Enforce invariants in the database where practical and in domain services where necessary.
- Do not add abstractions, generic frameworks, or dependencies without a concrete reason.
- Never hardcode secrets or environment-specific URLs.
- Do not create placeholder implementations that return success without doing the real work.

### After implementation

Run the narrowest relevant tests first, then applicable checks:
- package build
- API build/typecheck
- frontend build/typecheck
- lint
- unit and integration tests
- migration generation and SQL review, when schema changes
- end-to-end tests, when user flows change

Report:
1. Files changed.
2. What changed and why.
3. Commands/tests actually run and their actual results.
4. What was not tested.
5. Remaining risks or follow-up work.

Never say tests passed if they were not run. Never claim a deployment or migration succeeded without observed confirmation.

## 7. Database and migration rules

- All schema definitions belong in `packages/database/src/schema/`.
- The schema barrel is `packages/database/src/schema/index.ts`.
- The package public entry point is `packages/database/src/index.ts`.
- Use `.js` extensions in relative imports/exports when required by the package's ESM + NodeNext TypeScript configuration.
- Keep database client creation explicit; importing schema files must not open a connection.
- The NestJS database module owns the shared connection lifecycle.
- Use migrations for schema changes.
- Workflow: inspect current schema → edit Drizzle schema → run `db:generate` → inspect generated SQL → apply migration to the intended environment → verify live schema.
- Do not run migration commands blindly after generation errors.
- Never edit an already-applied shared migration. Add a new forward migration.
- Verify current migration state before creating or applying a migration.
- Avoid destructive migrations unless explicitly approved and backed by a safe data plan.
- Use foreign keys, unique constraints, check constraints, and indexes intentionally.
- Consider concurrency and transaction boundaries for every inventory, booking, payment, and check-in transition.

### Critical inventory invariants

```text
available = quantity - quantity_sold - quantity_reserved
quantity_sold >= 0
quantity_reserved >= 0
quantity_sold + quantity_reserved <= quantity
```

Reservation must atomically update inventory only if sufficient quantity is available. Booking creation and inventory reservation must succeed or fail together.

Reservation expiry/release and payment confirmation must be idempotent. A retry must not double-release or double-sell inventory.

## 8. Booking and payment safety

- Keep booking status and payment status separate.
- Store every payment attempt.
- Create provider orders server-side.
- Verify webhook signatures server-side.
- Persist webhook event IDs/idempotency keys and process each event once.
- Validate provider IDs, amount, currency, and booking relationship before state changes.
- Never trust the browser redirect or frontend callback as proof of payment.
- Confirm the booking and move reserved inventory to sold in a transaction.
- Release inventory on failed/expired/cancelled reservations exactly once.
- Do not implement refunds, payouts, GST, or settlement assumptions until their business rules are approved.

## 9. Authentication and authorization safety

Authentication is owned by NestJS.

- Use Argon2 for password hashing.
- Never store plaintext passwords.
- Use short-lived access tokens.
- Design refresh sessions for rotation and revocation; store token hashes, not raw refresh tokens, if persisted.
- Do not choose token storage/transport without considering the actual web/API origin and CSRF model.
- Keep signing secrets in environment variables.
- Validate token expiry and claims.
- Rate-limit sensitive endpoints.
- Do not leak secrets or tokens in logs.
- Check resource ownership and organizer membership for every protected operation.
- Test cross-organizer access denial, not only successful access.
- Add email verification and password reset before production readiness.

## 10. API conventions

- Use `/api/v1` as the API prefix.
- Keep controllers thin and delegate to services.
- Validate all request input.
- Use consistent HTTP status codes and error response shapes.
- Do not expose internal stack traces to clients.
- Apply authentication guards and permission checks at the right boundary.
- Public event discovery must respect visibility and publication status.
- Organizer endpoints must be scoped to the authenticated user's authorized organizer memberships.
- Staff check-in endpoints must be scoped to the correct event/organizer and permission.

## 11. Frontend conventions

- Next.js consumes the API; it is not the source of business truth.
- Keep UI components reusable but do not create a design system prematurely.
- Handle loading, empty, success, and error states.
- Build responsive and accessible flows.
- Do not show payment success until the backend confirms booking state.
- Do not store secrets in client-exposed environment variables.
- Use API contracts and validation consistently; do not duplicate business rules in the browser.

## 12. Testing expectations

Prioritize tests around risk, not only line coverage.

Required high-value tests:
- Passwords are hashed and login rejects invalid credentials.
- Refresh-token rotation/revocation behaves correctly.
- A user cannot access another organizer's data.
- Draft/private events are not exposed publicly.
- Event time and ticket sale-window validation works.
- Ticket inventory cannot be oversold under concurrent reservation attempts.
- Reservation expiry releases inventory once.
- Duplicate payment webhooks do not duplicate state transitions.
- Payment amount/currency mismatch is rejected.
- A failed payment does not confirm a booking.
- A ticket cannot be checked in twice.
- Cancelled/refunded/invalid tickets cannot be checked in.

Use a real PostgreSQL-compatible test environment for transaction and concurrency tests. Mocks alone are insufficient for proving database locking and constraints.

## 13. Environment and secrets

- Root `.env` is local-only and must be in `.gitignore`.
- `.env.example` contains variable names with empty or safe placeholder values only.
- Never print or paste real database URLs, passwords, JWT secrets, Razorpay secrets, or webhook secrets.
- Do not commit production credentials or real customer data.
- Verify which working directory is used when loading environment files.
- Prefer explicit, predictable configuration over implicit path assumptions.
- Production secrets must be configured in the deployment platform's secret manager/environment settings.

## 14. Git and collaboration workflow — GitHub Flow with `develop`

MakeMyEntry uses a GitHub Flow–inspired workflow with a permanent `develop` integration branch. This is the project's agreed adaptation, not strict canonical GitHub Flow.

### Branch roles

- `main`: stable, releasable production branch.
- `develop`: shared integration branch; normal task branches target this branch.
- Short-lived branches: create feature, bugfix, and hotfix branches from `develop`.

### Normal task workflow

1. Inspect `git status` and preserve all unrelated user changes.
2. Fetch and update local `develop` from `origin/develop`.
3. Create a focused branch from `develop`, such as `feat/auth-registration`, `fix/booking-expiry`, or `hotfix/webhook-signature`.
4. Implement the task and run relevant checks.
5. Push the branch and open a pull request targeting `develop`.
6. Obtain review and passing required CI checks.
7. Squash-merge into `develop` and delete the short-lived branch.

### Release workflow

- Promote a tested `develop` to `main` through a pull request from `develop` to `main`.
- Review release notes, migrations, environment configuration, and deployment impact before merging.
- Create a release tag only when an actual release is approved.

### Emergency production hotfix

If a production emergency cannot wait for normal integration:
- Branch from `main` and open a reviewed hotfix PR to `main`.
- After merging, back-merge or cherry-pick the exact fix into `develop`.
- Verify both branches contain the fix; do not allow them to drift.

### Safety rules

- Never commit directly to `main` or `develop`.
- Do not assume the current branch or base; inspect Git state first.
- Do not reset, clean, force-push, or discard user work unless explicitly authorized.
- Keep commits focused and descriptive.
- Do not add AI attribution lines to commits or documentation.
- Before opening a PR, run relevant checks and summarize behavior, test evidence, schema changes, and risks.
- Update `plan.md` checkboxes only when implementation is verified in the repository.
- Significant architecture changes require an ADR and explicit approval.

## 15. How to handle ambiguity

If a requirement is ambiguous or a decision is not in `plan.md`:
1. Search the repository and docs for an existing decision.
2. Explain the specific ambiguity and its consequences.
3. Ask one focused question if the choice changes architecture, security, money, data, or product scope.
4. If it is a low-risk implementation detail, choose the simplest reversible option and document the assumption.

Do not ask the user to repeat decisions already documented.

## 16. Current project status snapshot

This is a historical snapshot, not a substitute for checking the repository:

- pnpm + Turborepo monorepo has been scaffolded.
- Next.js app exists in `apps/web`.
- NestJS app exists in `apps/api`.
- Neon PostgreSQL connection was tested successfully through NestJS.
- Drizzle schema/migrations have been created for users, organizers, organizer memberships, events, venues, ticket types, bookings, booking items, and payments; verify each migration and live table before relying on this list.
- Ticket inventory columns `quantity_sold` and `quantity_reserved` and a database check constraint were added in migration `0009_luxuriant_virginia_dare.sql`; confirm this migration is present and applied in the target database.
- Shared database package is linked to the API and its TypeScript build succeeded.
- A temporary `/health/db` endpoint was used to verify connectivity. Decide whether to retain it, replace it with a proper health module, or remove it before production.
- Authentication has not yet been implemented. Package installation/folder creation may have been started; inspect actual state before proceeding.
- No production deployment should be assumed.

## 17. First task when resuming development

Do not immediately start coding authentication based only on this file.

First inspect:
- `git status` and current branch.
- root and app package manifests.
- `apps/api/src/app.module.ts`, `main.ts`, and `database/`.
- `packages/database/src/client.ts`, both index files, `tsconfig.json`, and package exports.
- all schema files and migration SQL.
- existing auth-related dependencies and files.
- whether the database health endpoint is temporary or intended to remain.

Then report a concise implementation-readiness review:
- verified working state
- discrepancies between docs and code
- schema gaps that affect authentication or later booking
- recommended next small step

Only then implement the next approved task.
