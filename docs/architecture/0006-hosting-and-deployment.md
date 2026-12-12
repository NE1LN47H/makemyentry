# ADR 0006: Hosting and Deployment Topology

## Status
Accepted (MVP)

## Decision
Deploy MakeMyEntry using managed services aligned with the monorepo architecture:

- **Frontend (`apps/web`)**: Vercel (Next.js App Router, automatic preview deployments on PRs, production from `main`).
- **Backend API (`apps/api`)**: Managed Node.js container service (Railway / Render / Fly.io) running `node dist/main` with `rawBody` enabled for webhook verification and `/api/v1/health` for liveness/readiness probes.
- **Database**: Neon Serverless PostgreSQL (`DATABASE_URL` pooled connection for runtime; `DIRECT_URL` / direct connection for `drizzle-kit migrate`).
- **Payments**: Razorpay Orders API + HMAC-SHA256 verified webhooks (`/api/v1/webhooks/razorpay`).
- **Email**: Resend (`RESEND_API_KEY`, `EMAIL_FROM`).

## Consequences
- Zero Kubernetes/ECS operational overhead for MVP while preserving strict database/API isolation.
- Horizontal scaling of `apps/api` is safe because all booking inventory, refresh sessions, webhook idempotency, and ticket check-ins use atomic PostgreSQL transactions.
