# Production Readiness & Operations Checklist

## 1. Required Environment Variables
### Backend (`apps/api`)
- `NODE_ENV=production`
- `PORT=4000`
- `DATABASE_URL` (Neon pooled PostgreSQL URI with `sslmode=require`)
- `JWT_ACCESS_SECRET` (minimum 32-character cryptographic secret)
- `CORS_ORIGIN` (comma-separated allowed web origins, e.g. `https://makemyentry.in`)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `RESEND_API_KEY`, `EMAIL_FROM`

### Frontend (`apps/web`)
- `NEXT_PUBLIC_API_URL` (e.g. `https://api.makemyentry.in/api/v1`)

## 2. Database Migrations & Backups
- Run `pnpm --filter @makemyentry/database db:migrate` as a release step before starting new API containers.
- Enable Neon Point-in-Time Recovery (PITR) and verify daily backup retention before production launch.

## 3. Health Checks, Logging & Rate Limiting
- Health probe: `GET /api/v1/health`
- `AllExceptionsFilter` masks internal 5xx errors in HTTP responses while logging stack traces server-side.
- Global rate limiting (`120 req/min`) and strict auth/webhook throttling (`20 req/min` on auth, `60 req/min` on webhooks) via `@nestjs/throttler`.
