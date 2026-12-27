# ReelPartner.ai — Backend API

NestJS 11 + Prisma + PostgreSQL. Deployed independently from the frontend repo (`../frontend`).

## Quick start
```bash
pnpm install
cp .env.example .env        # then set JWT_ACCESS_SECRET / JWT_REFRESH_SECRET (32+ random chars each)
pnpm db:up                  # Postgres via docker compose (host port from POSTGRES_PORT)
pnpm db:migrate             # create schema (dev)   | production: pnpm db:deploy
pnpm db:seed                # 6 starter packages (idempotent; never overwrites edits)
ADMIN_EMAIL=you@x.com ADMIN_NAME="You" ADMIN_PASSWORD='Strong-Pass-1' pnpm admin:create   # or run interactively
pnpm dev                    # http://localhost:4000/api/v1  ·  Swagger: /api/docs
```
Scripts: `lint`, `typecheck`, `test` (unit), `test:e2e` (needs the `reelpartner_test` DB created by compose), `build`, `storage:cleanup`.

## Architecture
- Global guards (default-deny): Throttler → CSRF → JWT (`@Public()` opts out) → Roles (`SUPER_ADMIN`, `ADMIN`).
- Uniform envelope `{ success, message, data, meta? }`; errors carry `errors[{field,message}]`.
- Auth: httpOnly cookies, rotating refresh tokens with reuse detection (hashed at rest), CSRF double-submit (`rp_csrf` cookie + `X-CSRF-Token`) plus Origin allowlist.
- Enquiries: idempotent via `Idempotency-Key`; race-safe references `RP-YYYY-NNNNNN`; emails go through a DB outbox (`EmailNotification`) sent after commit and retried by cron with backoff.
- Uploads: private, signed, magic-byte checked. `STORAGE_DRIVER=local` (dev) or `cloudinary`. Abandoned uploads are purged hourly.

## Environment
See `.env.example` (all variables documented). Key ones: `DATABASE_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `API_PUBLIC_URL`, `COOKIE_DOMAIN`, `STORAGE_DRIVER`, `CLOUDINARY_*`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL`, `SWAGGER_*`.

Without `RESEND_API_KEY`, emails are recorded as **SKIPPED** (never falsely SENT). Without Cloudinary, use `STORAGE_DRIVER=local`.

## Deployment (Railway / Render / any Docker host)
1. Provision Postgres; set `DATABASE_URL`.
2. Deploy this folder with the included `Dockerfile` (runs `prisma migrate deploy` on start).
3. Set `NODE_ENV=production`, strong JWT secrets, `FRONTEND_URL` and `CORS_ORIGINS` to the exact frontend origin(s), `API_PUBLIC_URL` to the API's public URL.
4. Cookies across subdomains (`reelpartner.ai` ↔ `api.reelpartner.ai`): set `COOKIE_DOMAIN=.reelpartner.ai`; HTTPS is required (secure cookies). Use a persistent volume for local storage or switch to Cloudinary.
5. Create the first admin once: `pnpm admin:create`. Enable Postgres backups at your provider.

## Troubleshooting
- **Port in use**: change `POSTGRES_PORT` in `.env` (and `DATABASE_URL`).
- **Prisma `EPERM` on Windows during build**: stop running dev servers, then rebuild.
- **Build produces no `dist`**: delete `*.tsbuildinfo` (incremental is disabled for builds now).
- **403 on writes**: CSRF — the request Origin must be in `CORS_ORIGINS` and the `X-CSRF-Token` header must match the `rp_csrf` cookie.
- Compose uses project name `reelpartner` so it cannot collide with other repos' containers.

## Not verified
Cloudinary uploads and Resend delivery are implemented but untested without real credentials.

## Use pnpm, not npm
This repo is pnpm-managed (lockfile: `pnpm-lock.yaml`). Running `npm i` in a pnpm-installed folder fails with `Cannot read properties of null (reading 'matches')`. Install pnpm once (`npm i -g pnpm`, or `corepack enable`), then use `pnpm install` / `pnpm dev` (alias: `pnpm start:dev`). If you already ran npm, delete `node_modules` and any `package-lock.json` first.

### pnpm 11+/12 notes
Newer pnpm refuses packages published in the last 24h (`ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`) and blocks dependency build scripts by default. This repo pins safe versions and lists allowed builds in `pnpm-workspace.yaml` (settings only; not a monorepo). If you add a dependency and hit the age error, wait a day or pick an older version.
