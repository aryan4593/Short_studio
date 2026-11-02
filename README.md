# Agentic AI YouTube Shorts Studio

A production-oriented foundation for a SaaS that will turn a prompt into a reviewed YouTube Short. **Phases 1 and 2 are implemented:** a JavaScript monorepo, Clerk-protected dashboard/API, PostgreSQL/Prisma persistence, Redis/BullMQ workers, and asynchronous script generation with Gemini, GroqCloud, OpenRouter, optional Ollama, or an explicitly selected test-only mock. A deterministic prompt optimization pass creates a structured creative brief and scene arc before generation without adding a second model call. Users can generate, edit, regenerate, and approve script drafts. Media generation/rendering and YouTube publishing remain future phases.

## Architecture

The initial architecture is a modular monolith with independently runnable workers. The web app calls the REST API with a Clerk bearer token when Clerk is configured. The API validates requests and enforces user ownership; Prisma stores projects and jobs in PostgreSQL; BullMQ/Redis delivers jobs to a separate worker. HTTP requests enqueue and return without waiting for work. The existing deterministic infrastructure check remains available for project setup. Script requests are validated and persisted as generation jobs; workers invoke only the explicitly selected provider, validate structured output and timing, then persist scripts and scenes. HTTP handlers never wait for an LLM response.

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
  ai-core/             script prompts, schemas, workflow, deterministic quality checks
  ai-providers/        Ollama, Gemini, and visibly test-only mock adapters
  video-engine/        reserved for rendering and storage adapters
  shared/              shared queue names and job defaults
  config/              reserved for shared configuration
infrastructure/        deployment infrastructure (deferred)
docs/                  architecture, API, database, development, decisions, logs
```

## Phase 1 and Phase 2 checklist

- [x] Create npm workspaces using modern JavaScript (ES modules) and JSX; do not add TypeScript.
- [x] Add a professional dark dashboard, shadcn-compatible JavaScript UI primitive, React Router, and TanStack Query.
- [x] Wire Clerk sign-in/up UI and server middleware; local development can run without Clerk credentials.
- [x] Protect `/dashboard` and project/job API routes when Clerk is enabled; scope project and job queries to the authenticated owner.
- [x] Add Express health/readiness endpoints, Zod environment validation, structured logs, CORS, Helmet, and rate limiting.
- [x] Add PostgreSQL service, Prisma JavaScript client, initial product data models, and migration commands.
- [x] Add project creation, idempotency-key handling, Redis/BullMQ submission with retry defaults, database-backed job status, and a separate worker processor.
- [x] Add an end-to-end API→queue→worker→database smoke script; no AI provider is invoked.
- [x] Add shared ESLint and Prettier configurations.
- [x] Add provider-independent Ollama/Gemini/mock LLM adapters; use explicit provider selection with no silent fallback.
- [x] Add Zod-validated script generation, deterministic word-timing checks, and a single correction attempt.
- [x] Add deterministic prompt optimization that translates the validated request into a structured creative brief and scene arc without an extra provider call.
- [x] Persist generated scripts/scenes, generation metadata, provider/model, and draft/approved state through Prisma migrations.
- [x] Add owner-scoped generation, retrieval, project history, edit, regenerate, and approve REST endpoints.
- [x] Add script configuration, job progress, scene editor, save, regenerate, and approval screens.
- [x] Add provider/workflow/API/worker unit tests and a DB/Redis-backed end-to-end integration test.

### Future phases (not implemented)

- [ ] **Phase 3 — Media generation:** add image, licensed-stock, video, Piper TTS, transcription, and subtitle adapters; verify each provider's production pricing and terms.
- [ ] **Phase 4 — Video rendering:** add local storage abstraction and FFmpeg scene composition, vertical 1080×1920/30 FPS H.264/AAC output, synchronized subtitles, licensed background music, and deterministic quality checks.
- [ ] **Phase 5 — YouTube publishing:** add Google OAuth with encrypted tokens, channel management, approval, resumable upload, scheduling, and upload status tracking using the official YouTube Data API.
- [ ] **Phase 6 — Production hardening:** add automated unit/integration/e2e coverage, monitoring, security and load reviews, recovery drills, deployment, managed storage, and horizontal worker scaling.

## Local setup

Prerequisites: Node.js 22.12+, npm 10.8+, Docker Compose v2, and a configured LLM provider. Gemini is the default and requires a Google AI API key. GroqCloud and OpenRouter are optional cloud providers. Ollama remains available when explicitly selected; cloud providers do not initialize it. The mock provider is for tests only and visibly labels its output.

```bash
cp .env.example .env
docker compose up -d --wait
npm install
npm run db:generate
npm run db:format
npm run db:migrate
npm run dev
```

Open <http://localhost:5173/dashboard>, create a project, select **Generate script**, configure the target, and wait for the job to open the script editor. Save edits and approve the draft when ready. If upgrading an existing Phase 1 database that has no migration history, follow the baseline instructions in `docs/DEVELOPMENT.md` instead of running `migrate dev` immediately. Run `npm test` for deterministic tests and `npm run test:integration` with PostgreSQL and Redis running for the HTTP→BullMQ→mock-provider→database flow. `npm run smoke` still checks the Phase 1 infrastructure path.

API liveness is at <http://localhost:4000/api/health>; PostgreSQL/Redis readiness is at <http://localhost:4000/api/health/ready>. Run `npm run build`, `npm run lint`, and `npm run format:check` for checks. `npm run db:studio` opens Prisma Studio. Use `npm run db:format` to format the native Prisma schema. `npm run dev` starts web, API, and worker together; alternatively each workspace has its own `dev`/`start` command.

Stop services with `docker compose down`. Add `-v` only when you intend to remove the local PostgreSQL and Redis data volumes.

## Environment variables

| Variable                                 | Purpose                                                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                               | Runtime environment; use `development` locally.                                                                                       |
| `LOG_LEVEL`                              | Pino structured log level; defaults to `info`.                                                                                        |
| `API_PORT`                               | Express port; defaults to `4000`.                                                                                                     |
| `MAX_PROJECT_PROMPT_LENGTH`              | Server-side prompt limit; defaults to 2,000 characters.                                                                               |
| `CORS_ORIGIN`                            | Allowed browser origin; defaults to `http://localhost:5173`.                                                                          |
| `AUTH_MODE`                              | `development` disables Clerk middleware locally; `clerk` enables it. Production requires `clerk`.                                     |
| `CLERK_PUBLISHABLE_KEY`                  | Public Clerk key read by the Express middleware.                                                                                      |
| `CLERK_SECRET_KEY`                       | Server-only Clerk secret. Never expose it through a `VITE_` variable.                                                                 |
| `VITE_CLERK_PUBLISHABLE_KEY`             | Optional public key enabling Clerk UI in the web app.                                                                                 |
| `VITE_API_URL`                           | API origin used by the web app; defaults to `http://localhost:4000`.                                                                  |
| `DATABASE_URL`                           | PostgreSQL connection URL.                                                                                                            |
| `REDIS_URL`                              | Redis connection URL.                                                                                                                 |
| `WORKER_CONCURRENCY`                     | Worker concurrency, 1–32; defaults to 2.                                                                                              |
| `LLM_PROVIDER`                           | Explicit provider selection: `gemini` (default), `groq`, `openrouter`, `ollama`, or `mock`. Failures never trigger provider fallback. |
| `OLLAMA_BASE_URL`                        | Local Ollama API URL; defaults to `http://localhost:11434`.                                                                           |
| `OLLAMA_MODEL`                           | Required Ollama model name, configured by the operator. `.env.example` shows `qwen2.5:7b`.                                            |
| `GEMINI_API_KEY`                         | Optional server-only Google AI API key, required only when `LLM_PROVIDER=gemini`.                                                     |
| `GEMINI_MODEL`                           | Gemini model name, configured by the operator. `.env.example` shows `gemini-2.5-flash`.                                               |
| `GROQ_API_KEY`, `GROQ_MODEL`             | Server-only GroqCloud key and model; required when selected.                                                                          |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Server-only OpenRouter key and model; required when selected.                                                                         |
| `LLM_TIMEOUT_MS`                         | Provider request timeout, 1,000–300,000 ms; defaults to 120,000.                                                                      |
| `LLM_MAX_RETRIES`                        | Retries for HTTP 429/5xx and timeouts, 0–5; defaults to 2.                                                                            |
| `LLM_RETRY_BASE_DELAY_MS`                | Exponential backoff base delay; defaults to 250 ms.                                                                                   |
| `SCRIPT_WORDS_PER_MINUTE`                | Approximate voiceover pacing for quality checks; defaults to 145.                                                                     |
| `SMOKE_TEST_BEARER_TOKEN`                | Optional short-lived Clerk token used only by the smoke script when Clerk auth is enabled.                                            |
| `API_BASE_URL`                           | Optional API origin for the smoke script; defaults to `http://localhost:4000`.                                                        |
| `OAUTH_TOKEN_ENCRYPTION_KEY`             | Reserved for OAuth token encryption in the publishing phase; never commit a real key.                                                 |

The `.env.example` database credentials are local-only Docker defaults. Production credentials belong in a secret manager, never in source control. No free production access to AI, media, or publishing services is assumed.

## Dependencies and why they are here

- **React, Vite, Tailwind CSS, shadcn conventions:** dashboard and styling. shadcn/ui components are source-owned, so the project contains JavaScript-compatible `components.json` and local UI primitives instead of a runtime UI package.
- **React Router, TanStack Query:** client navigation and server-state caching.
- **Clerk React and Clerk Express:** sign-in/up UI and server session verification. Local mode does not require credentials.
- **Express, Zod, Helmet, CORS, express-rate-limit, Pino:** REST server, runtime configuration validation, HTTP security defaults, origin control, rate limiting, and structured logs.
- **Prisma Client and Prisma CLI:** PostgreSQL data access and migrations. Prisma 6 `prisma-client-js` generates a JavaScript client; the schema remains native `.prisma`. This intentionally stays on Prisma 6 because Prisma 7's preferred generator emits TypeScript source; see [ADR-0001](docs/decisions/0001-javascript-and-prisma-client.md) for the compatibility trade-off.
- **BullMQ and ioredis:** durable job queues and independently scalable workers.
- **Ollama and Gemini adapters:** use the built-in Node.js `fetch`; no provider SDK or additional runtime dependency was added. Provider contracts and test-only mock live in `packages/ai-providers`.
- **Node.js test runner:** provider, validation, ownership, worker, and optional full-flow tests run without a separate test dependency.
- **ESLint, Prettier, concurrently, dotenv-cli:** consistent JavaScript quality/formatting, one-command development, and loading the root env file for Prisma workspace commands.

Phase 2 adds LLM script generation only. No LangGraph, image/video generation, TTS, transcription, FFmpeg, or YouTube API dependencies are included.

## Verification status

The deterministic test suite, frontend production build, ESLint, Prettier, and Prisma schema validation are run during Phase 2 implementation. The integration test requires local PostgreSQL/Redis and is reported separately; a live Ollama/Gemini call requires that provider to be configured and reachable.

## Risks and follow-up

- Scripts are generated from model knowledge without a web research step. Review factual claims before use; the system does not independently verify them. Mock provider output is test data only.
- Local `AUTH_MODE=development` uses a single local development identity without login. Production requires Clerk and all private endpoints must keep explicit ownership scoping.
- OAuth fields are named as ciphertext, but encryption/key rotation and secret-manager integration are not implemented yet.
- The API persists a job before enqueueing it; enqueue failure is written as a failed job. A transactional outbox/reconciliation loop is still needed for stronger recovery from a process crash between the database commit and Redis enqueue.
- Queue/job idempotency is keyed per owner and BullMQ job ID. Add cancellation/recovery policy before real generation work.
- Local ports and Docker passwords are development-only. Production needs managed services, TLS, secret rotation, storage backups, observability, and deployment-specific scaling decisions.
- Provider pricing, free tiers, API availability, licensing, and terms must be verified when integrations are selected.

## Shared agent context

Before development, read [AGENTS.md](AGENTS.md), [HANDOFF.md](HANDOFF.md), and [TASKS.md](TASKS.md). Architecture and concrete API/schema details are documented in `docs/`.
