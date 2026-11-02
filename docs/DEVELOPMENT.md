# Development Guide

## Requirements

- Node.js 22.12 or newer and npm 10.8 or newer.
- Docker Compose v2 for local PostgreSQL and Redis.
- Git for source control. FFmpeg and AI-provider credentials are not needed in Phase 1.

Use JavaScript ES modules (`.js`) for backend, worker, and packages; use `.jsx` for React. No TypeScript source/config is used. Prisma schema stays `.prisma`.

## First-time setup

From the repository root:

```bash
cp .env.example .env
docker compose up -d --wait
npm install
npm run db:generate
npm run db:migrate
npm run dev
```

Open <http://localhost:5173/dashboard>. The API uses port 4000. API/worker processes read the root `.env`; Vite reads it from the root but exposes only `VITE_` values to browser code. The API validates required configuration at startup.

## Clerk setup

Without Clerk keys, `AUTH_MODE=development` enables the dashboard and project/job routes using a single local development identity. This mode is rejected in production. To test hosted Clerk auth:

1. Create a Clerk development application.
2. Set `AUTH_MODE=clerk`.
3. Set `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` for Express.
4. Set `VITE_CLERK_PUBLISHABLE_KEY` to the public key for the browser.
5. Restart `npm run dev`; `/dashboard` will require an active session and client API calls send a Clerk bearer token.

Never set the Clerk secret in a `VITE_` variable. The API explicitly checks authentication and scopes project/job reads to the authenticated user.

## Run and exercise the flow

With `npm run dev` running, open the dashboard, create a project, and watch the persisted job status change. The worker performs a deterministic infrastructure check and says explicitly that it did no AI generation.

For an API→PostgreSQL→Redis/BullMQ→worker→PostgreSQL check from a second terminal:

```bash
npm run smoke
```

In Clerk mode, set `SMOKE_TEST_BEARER_TOKEN` in the shell before running the smoke script. The script creates a new test project/job each time.

## Local services

```bash
docker compose ps
docker compose logs -f postgres redis
docker compose down
```

The Compose file uses development-only credentials and persistent volumes. `docker compose down -v` deletes local data volumes.

### Troubleshooting startup

- If `docker compose` reports `unknown shorthand flag: 'd'`, the Docker Compose CLI plugin is missing. On Ubuntu/Debian with Docker's apt repository configured, install it with `sudo apt-get update && sudo apt-get install docker-compose-plugin`, then confirm `docker compose version` works. See [Docker's Linux Compose installation guide](https://docs.docker.com/compose/install/linux/).
- If `npm install` reports `ETARGET` for a package version, confirm this repository's package manifests are current and rerun `npm install`. The checked-in `lucide-react` range is `^0.577.0`.
- If npm install exits early, later errors such as `dotenv: not found` or `concurrently: not found` are expected because workspace dependencies were not installed. Fix the install error first, then rerun the setup commands.

## Useful commands

```bash
npm run build          # production-build the web app
npm run lint           # ESLint across JS/JSX files
npm run format         # format source and docs
npm run format:check   # check formatting without modifying files
npm run db:generate    # generate Prisma JavaScript client
npm run db:migrate     # create/apply local development migration
npm run db:studio      # launch Prisma Studio
npm run smoke          # execute backend infrastructure smoke flow
```

`GET /api/health` is liveness; `GET /api/health/ready` checks PostgreSQL and Redis. `npm run dev` starts the web, API, and worker concurrently. Each workspace can also be started separately with `npm run dev --workspace @shorts/web`, `@shorts/api`, or `@shorts/worker`.

## Code quality and conventions

- Use JavaScript ES modules or JSX only. Use JSDoc for queue payloads, complex objects, and public contracts.
- Validate request payloads and environment values with Zod. Return consistent JSON errors without leaking secrets/internal exceptions.
- Keep route handlers thin and use services for domain operations.
- Persist job state in PostgreSQL and use BullMQ for asynchronous transport. Keep processors idempotent; the current infrastructure check returns its saved result if retried after completion.
- Use root ESLint/Prettier settings. Keep credentials out of source, browser bundles, logs, and handoff docs.

## Verification status

This environment has no Node.js/npm or Docker CLI installed. Dependency installation, Compose startup, Prisma generation/migration, the smoke flow, frontend build, and ESLint/Prettier have not been run here.
