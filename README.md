# MakeMyEntry

MakeMyEntry is an event discovery, ticket booking, and event operations platform connecting attendees, event organizers, and event staff.

The project is being built as a TypeScript monorepo with a Next.js frontend, a NestJS modular-monolith API, and PostgreSQL on Neon accessed through Drizzle ORM.

> **Project status:** Early foundation / MVP development. The repository and database connection have been scaffolded and tested locally. Authentication, complete booking flows, payments, ticket issuance, and check-in are planned work and should not be considered production-ready.

## Product overview

MakeMyEntry aims to support:

- Attendees discovering events, booking tickets, paying, and accessing their tickets.
- Organizers managing events, ticket types, bookings, and teams.
- Event staff validating tickets and checking attendees in.
- Platform administrators managing platform-level operations.

A user can be an attendee and also belong to multiple organizers. Organizer roles are scoped to organizer membership; platform-admin access is separate.

## MVP scope

The first MVP focuses on:

- User authentication and profiles.
- Organizer accounts and team membership.
- Event creation, editing, publishing, and discovery.
- Venues and event schedules.
- General-admission ticket types, including free and paid tickets.
- Ticket inventory reservation that prevents overselling.
- Bookings and payment attempts.
- Razorpay payment verification through server-side webhooks.
- Ticket wallet / QR tickets and event check-in.

Reserved seating, seat maps, transfers, promo codes, waitlists, subscriptions, native mobile apps, advanced analytics, and AI features are outside the initial MVP unless separately approved.

## Technology stack

| Layer | Technology |
|---|---|
| Language | TypeScript |
| Frontend | Next.js, React |
| Backend | NestJS |
| Backend architecture | Modular monolith |
| Database | PostgreSQL (Neon) |
| ORM | Drizzle ORM |
| Workspace | pnpm workspaces |
| Build orchestration | Turborepo |
| Authentication | NestJS-managed; Argon2 password hashing and token/session lifecycle planned |
| Initial payment provider | Razorpay |
| Currency | INR, stored as integer paise |

The frontend must call the NestJS API. It must not connect directly to PostgreSQL. The API owns business rules, authentication, authorization, and database access.

## Repository structure

```text
makemyentry/
├── apps/
│   ├── web/                 # Next.js frontend
│   └── api/                 # NestJS API
├── packages/
│   ├── database/            # Drizzle schema, client, migrations
│   ├── shared/              # Shared types/utilities, when needed
│   └── validators/          # Shared validators, when needed
├── docs/
│   └── architecture/        # Architecture decision records and diagrams
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── plan.md
├── antigravity.md
└── README.md
```

Some folders shown above may be created as development progresses. Check the repository before assuming they already exist.

## Prerequisites

Install:

- Node.js version compatible with the repository's package engines.
- pnpm version specified in the root `package.json`.
- Git.
- A Neon PostgreSQL project/database for local database work.

Check versions:

```cmd
node --version
pnpm --version
git --version
```

## Getting started

### 1. Clone the repository

```cmd
git clone https://github.com/NE1LN47H/makemyentry.git
cd makemyentry
```

If you already have the project locally, open CMD in the project root instead.

### 2. Install dependencies

```cmd
pnpm install
```

### 3. Configure environment variables

Create a root `.env` file based on `.env.example`.

Example variable names (use your own local values):

```env
DATABASE_URL=
```

Do not commit `.env`. Do not paste database credentials into issues, pull requests, logs, or chat messages. Keep `.env.example` free of real secrets.

Additional variables will be added as features are implemented, for example authentication secrets and Razorpay credentials. Document new variable names in `.env.example` without adding actual values.

### 4. Build the shared database package

```cmd
pnpm --filter @makemyentry/database build
```

### 5. Start the applications

From the monorepo root:

```cmd
pnpm dev
```

Expected local applications, if both workspace dev scripts are configured:

- Web: `http://localhost:3000`
- API: `http://localhost:4000`

Check the actual scripts in the root and app `package.json` files if a command is unavailable.

### 6. Verify API database connectivity

A temporary database health endpoint was added during foundation testing:

```text
http://localhost:4000/health/db
```

If it is still present and the API environment is configured correctly, it should return the connected database name and server time. Do not expose database metadata publicly in production; replace this temporary endpoint with an appropriately restricted health check.

## Database development

The Drizzle package is located at `packages/database`.

Run database commands from that directory:

```cmd
cd packages\database
pnpm db:generate
```

Inspect the generated SQL under `packages/database/drizzle/` before applying it.

Then, only after reviewing the migration:

```cmd
pnpm db:migrate
```

Open Drizzle Studio when needed:

```cmd
pnpm db:studio
```

### Demo seed data (for local testing & Playwright)

MakeMyEntry includes an idempotent, opt-in demo seed script (`apps/api/src/database/seed-demo.ts`) for local development, Playwright, and UI testing. It refuses to run in `production` unless `--force` or `ALLOW_DEMO_SEED=true` is explicitly set.

Seed demo data from the repository root:

```cmd
pnpm db:seed
```

Clean up only the demo seed records:

```cmd
pnpm db:seed:clean
```

**Tested demo credentials** (all pre-verified, password: `DemoPass!123`):

| Role | Email | Password | Notes |
|---|---|---|---|
| Organizer Owner | `organizer@demo.makemyentry.in` | `DemoPass!123` | Owns approved `MakeMyEntry Demo Live` org & 3 published demo events |
| Attendee | `attendee@demo.makemyentry.in` | `DemoPass!123` | Holds confirmed booking `MME-DEMO-0001` & valid QR ticket `MME-TKT-DEMO-0001` |
| Attendee 2 | `alex@demo.makemyentry.in` | `DemoPass!123` | Clean attendee account for checkout / waitlist testing |

**Migration rules:**
- Never run migrations blindly after a generation error.
- Review generated SQL before applying.
- Verify the target environment and current migration state.
- Do not edit migrations already applied to a shared database; create a new forward migration.
- Never use destructive changes without an explicit data-preservation plan.

## Important domain rules

### Money

Store money as integer paise:

```text
₹199.00 = 19900 paise
```

Do not use floating-point values for monetary calculations.

### Time

Store timestamps in UTC using timezone-aware database columns. Keep each event's IANA timezone (for example, `Asia/Kolkata`) for event display and local scheduling.

### Inventory

General-admission ticket inventory follows:

```text
available = quantity - quantity_sold - quantity_reserved
```

The system must prevent:

```text
quantity_sold + quantity_reserved > quantity
```

Inventory reservation must be atomic in PostgreSQL. A read-then-write check is not sufficient for concurrent checkout requests.

### Payments

Booking state and payment state are separate. A booking is not confirmed because the browser says payment succeeded. Paid bookings are confirmed only after the backend verifies the payment provider's webhook signature and validates the provider identifiers, amount, and currency. Webhook processing must be idempotent.

### Authorization

Organizer membership roles are `owner`, `admin`, `event_manager`, and `staff`. A user may belong to multiple organizers. Do not use a single global `users.role` column for attendee, organizer, and platform-admin permissions. Every organizer-scoped API operation must enforce authorization on the server.

## Branching strategy

MakeMyEntry uses a GitHub Flow–inspired workflow with a permanent `develop` integration branch.

- `main` is the stable, releasable production branch.
- `develop` is the shared integration branch.
- Create short-lived feature, bugfix, and hotfix branches from `develop`.
- Open pull requests from task branches into `develop`; merge after review and required checks.
- Promote a tested `develop` to `main` through a release pull request.
- For an emergency production hotfix, branch from `main`, merge the reviewed fix to `main`, then back-merge or cherry-pick it into `develop`.

Do not commit directly to `main` or `develop`. See [`plan.md`](./plan.md) and [`antigravity.md`](./antigravity.md) for the complete workflow.

## Development workflow

1. Read `plan.md` and `antigravity.md` before starting a substantial task.
2. Inspect current branch, working tree, package scripts, and relevant code.
3. Create a focused feature branch; do not work directly on `main`.
4. Implement the smallest coherent change.
5. Add or update tests, especially for security, money, inventory, and state transitions.
6. Run relevant build, lint, typecheck, and tests.
7. Review migration SQL for schema changes.
8. Update documentation and plan status only after verifying the implementation.
9. Open a focused pull request with behavior, tests, migrations, and known risks.

## Project documentation

- [`plan.md`](./plan.md) — product scope, architecture, data model, phases, and exit criteria.
- [`antigravity.md`](./antigravity.md) — persistent instructions for Antigravity-assisted exploration and development.

## Current implementation status

The following has been established or tested during the foundation work; verify against the current repository before relying on it:

- pnpm + Turborepo monorepo.
- Next.js app scaffold.
- NestJS API scaffold.
- Neon PostgreSQL connection.
- Drizzle ORM database package.
- Initial schemas/migrations for users, organizers, organizer membership, events, venues, ticket types, bookings, booking items, and payments.
- Ticket inventory tracking columns `quantity_sold` and `quantity_reserved` with a database check constraint.
- NestJS database service and database health endpoint.
- Successful NestJS query against Neon.

Not yet established as complete:
- Production-ready authentication and refresh-session management.
- Complete organizer authorization and invitations.
- Complete event and venue workflows.
- Atomic inventory reservation and expiry.
- End-to-end booking/payment flow.
- Verified, idempotent Razorpay webhook handling.
- Ticket issuance and QR validation.
- Staff check-in workflow.
- Production deployment, monitoring, backups, and security review.

## Roadmap

See [`plan.md`](./plan.md) for the full phased roadmap and acceptance criteria. The immediate next step is to inspect the actual repository and schema state, then complete the authentication design and implementation without assuming any unfinished scaffold is already production-ready.

## Security

- Never commit `.env` or credentials.
- Rotate any credential that has been exposed.
- Never log passwords, access tokens, refresh tokens, payment secrets, or webhook secrets.
- Do not store raw refresh tokens if refresh sessions are persisted.
- Do not trust frontend payment status.
- Do not treat frontend route protection as API authorization.

## License

No license has been selected yet. Unless a license is added to this repository, all rights remain with the copyright holder and reuse is not automatically granted.
