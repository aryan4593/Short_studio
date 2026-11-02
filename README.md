# Agentic AI YouTube Shorts Studio

A production-oriented foundation for a SaaS that will turn a prompt into a reviewed YouTube Short. **Only Phase 1 is implemented:** a JavaScript monorepo, dark React dashboard, Clerk-protected dashboard/API routes, project creation and ownership-scoped reads, PostgreSQL/Prisma persistence, local PostgreSQL and Redis, and an asynchronous BullMQ worker job. The job verifies project/queue/database wiring and explicitly does not perform AI generation. AI workflows, media generation/rendering, and YouTube publishing are future phases.

## Architecture

The initial architecture is a modular monolith with independently runnable workers. The web app calls the REST API with a Clerk bearer token when Clerk is configured. The API validates requests and enforces user ownership; Prisma stores projects and jobs in PostgreSQL; BullMQ/Redis delivers jobs to a separate worker. HTTP requests enqueue and return without waiting for work. The initial deterministic infrastructure-check processor persists job progress/results, performs no AI calls, and is safe to retry.

```text
Browser: React + Vite
    │ REST
    ▼
Express API ───────── PostgreSQL via Prisma
    │
    └── BullMQ ─ Redis ──► JavaScript worker ── PostgreSQL/Prisma
```

### Monorepo layout

```text
apps/
  web/                 React + Vite dashboard
  api/                 Express REST API
  worker/              BullMQ worker and reusable processor registry
packages/
  database/            Prisma schema and JavaScript client singleton
  ai-core/             reserved for later orchestration workflows
  ai-providers/        reserved for provider adapters and mocks
  video-engine/        reserved for rendering and storage adapters
  shared/              shared queue names and job defaults
  config/              reserved for shared configuration
infrastructure/        deployment infrastructure (deferred)
docs/                  architecture, API, database, development, decisions, logs
```

## Phase 1 checklist

- [x] Create npm workspaces using modern JavaScript (ES modules) and JSX; do not add TypeScript.
- [x] Add a professional dark dashboard, shadcn-compatible JavaScript UI primitive, React Router, and TanStack Query.
- [x] Wire Clerk sign-in/up UI and server middleware; local development can run without Clerk credentials.
- [x] Protect `/dashboard` and project/job API routes when Clerk is enabled; scope project and job queries to the authenticated owner.
- [x] Add Express health/readiness endpoints, Zod environment validation, structured logs, CORS, Helmet, and rate limiting.
- [x] Add PostgreSQL service, Prisma JavaScript client, initial product data models, and migration commands.
- [x] Add project creation, idempotency-key handling, Redis/BullMQ submission with retry defaults, database-backed job status, and a separate worker processor.
- [x] Add an end-to-end API→queue→worker→database smoke script; no AI provider is invoked.
- [x] Add shared ESLint and Prettier configurations.
- [ ] Install dependencies and run the build, smoke flow, lint, and format checks in an environment with Node.js and Docker.
- [ ] Add Clerk development keys to verify the hosted sign-in path.

### Future phases (not implemented)

- [ ] **Phase 2 — Script generation:** add provider contracts/mocks, Ollama adapter, research fact sourcing, structured script/storyboard outputs, and resumable stage persistence. Use LangGraph.js only if the workflow benefits from graph orchestration.
- [ ] **Phase 3 — Media generation:** add image, licensed-stock, video, Piper TTS, transcription, and subtitle adapters; verify each provider's production pricing and terms.
- [ ] **Phase 4 — Video rendering:** add local storage abstraction and FFmpeg scene composition, vertical 1080×1920/30 FPS H.264/AAC output, synchronized subtitles, licensed background music, and deterministic quality checks.
- [ ] **Phase 5 — YouTube publishing:** add Google OAuth with encrypted tokens, channel management, approval, resumable upload, scheduling, and upload status tracking using the official YouTube Data API.
- [ ] **Phase 6 — Production hardening:** add automated unit/integration/e2e coverage, monitoring, security and load reviews, recovery drills, deployment, managed storage, and horizontal worker scaling.

## Local setup

Prerequisites: Node.js 22.12+ with npm 10.8+, and Docker Compose v2. The current development environment has no Node.js/npm or Docker CLI, so these commands have not been run here.

```bash
cp .env.example .env
docker compose up -d --wait
npm install
npm run db:generate
npm run db:migrate
npm run dev
```

Open <http://localhost:5173/dashboard>, create a project, and watch its job move from queued to completed. The completion result says explicitly that no AI generation was performed. In a second terminal, run `npm run smoke` for a command-line API→PostgreSQL→Redis/BullMQ→worker→PostgreSQL check. With Clerk enabled, set `SMOKE_TEST_BEARER_TOKEN` to a development session token before running the smoke script.

API liveness is at <http://localhost:4000/api/health>; PostgreSQL/Redis readiness is at <http://localhost:4000/api/health/ready>. Run `npm run build`, `npm run lint`, and `npm run format:check` for checks. `npm run db:studio` opens Prisma Studio. `npm run dev` starts web, API, and worker together; alternatively each workspace has its own `dev`/`start` command.

Stop services with `docker compose down`. Add `-v` only when you intend to remove the local PostgreSQL and Redis data volumes.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Runtime environment; use `development` locally. |
| `LOG_LEVEL` | Pino structured log level; defaults to `info`. |
| `API_PORT` | Express port; defaults to `4000`. |
| `MAX_PROJECT_PROMPT_LENGTH` | Server-side prompt limit; defaults to 2,000 characters. |
| `CORS_ORIGIN` | Allowed browser origin; defaults to `http://localhost:5173`. |
| `AUTH_MODE` | `development` disables Clerk middleware locally; `clerk` enables it. Production requires `clerk`. |
| `CLERK_PUBLISHABLE_KEY` | Public Clerk key read by the Express middleware. |
| `CLERK_SECRET_KEY` | Server-only Clerk secret. Never expose it through a `VITE_` variable. |
| `VITE_CLERK_PUBLISHABLE_KEY` | Optional public key enabling Clerk UI in the web app. |
| `VITE_API_URL` | API origin used by the web app; defaults to `http://localhost:4000`. |
| `DATABASE_URL` | PostgreSQL connection URL. |
| `REDIS_URL` | Redis connection URL. |
| `WORKER_CONCURRENCY` | Worker concurrency, 1–32; defaults to 2. |
| `SMOKE_TEST_BEARER_TOKEN` | Optional short-lived Clerk token used only by the smoke script when Clerk auth is enabled. |
| `API_BASE_URL` | Optional API origin for the smoke script; defaults to `http://localhost:4000`. |
| `OAUTH_TOKEN_ENCRYPTION_KEY` | Reserved for OAuth token encryption in the publishing phase; never commit a real key. |

The `.env.example` database credentials are local-only Docker defaults. Production credentials belong in a secret manager, never in source control. No free production access to AI, media, or publishing services is assumed.

## Dependencies and why they are here

- **React, Vite, Tailwind CSS, shadcn conventions:** dashboard and styling. shadcn/ui components are source-owned, so the project contains JavaScript-compatible `components.json` and local UI primitives instead of a runtime UI package.
- **React Router, TanStack Query:** client navigation and server-state caching.
- **Clerk React and Clerk Express:** sign-in/up UI and server session verification. Local mode does not require credentials.
- **Express, Zod, Helmet, CORS, express-rate-limit, Pino:** REST server, runtime configuration validation, HTTP security defaults, origin control, rate limiting, and structured logs.
- **Prisma Client and Prisma CLI:** PostgreSQL data access and migrations. Prisma 6 `prisma-client-js` generates a JavaScript client; the schema remains native `.prisma`. This intentionally stays on Prisma 6 because Prisma 7's preferred generator emits TypeScript source; see [ADR-0001](docs/decisions/0001-javascript-and-prisma-client.md) for the compatibility trade-off.
- **BullMQ and ioredis:** durable job queues and independently scalable workers.
- **ESLint, Prettier, concurrently, dotenv-cli:** consistent JavaScript quality/formatting, one-command development, and loading the root env file for Prisma workspace commands.

No LangGraph, LLM, image/video generation, TTS, transcription, FFmpeg, or YouTube API dependencies are included in Phase 1.

## Risks and follow-up

- The dashboard creates projects and tracks infrastructure-check jobs; prompt research, scripts, visuals, and videos are not generated.
- Local `AUTH_MODE=development` uses a single local development identity without login. Production requires Clerk and all private endpoints must keep explicit ownership scoping.
- OAuth fields are named as ciphertext, but encryption/key rotation and secret-manager integration are not implemented yet.
- The API persists a job before enqueueing it; enqueue failure is written as a failed job. A transactional outbox/reconciliation loop is still needed for stronger recovery from a process crash between the database commit and Redis enqueue.
- Queue/job idempotency is keyed per owner and BullMQ job ID. Add cancellation/recovery policy before real generation work.
- Local ports and Docker passwords are development-only. Production needs managed services, TLS, secret rotation, storage backups, observability, and deployment-specific scaling decisions.
- Provider pricing, free tiers, API availability, licensing, and terms must be verified when integrations are selected.

## Shared agent context

Before development, read [AGENTS.md](AGENTS.md), [HANDOFF.md](HANDOFF.md), and [TASKS.md](TASKS.md). Architecture and concrete API/schema details are documented in `docs/`.
