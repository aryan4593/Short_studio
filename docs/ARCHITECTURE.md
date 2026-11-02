# Architecture

## Current architecture

The repository is an npm-workspaces modular monolith with a separately runnable JavaScript worker. App source uses modern JavaScript ES modules (`.js`) and React JSX (`.jsx`); TypeScript is intentionally excluded. `packages/database` owns the Prisma schema and generated JavaScript client. `packages/shared` contains queue identifiers/defaults and validated queue payloads. The AI core owns script prompts, output contracts, timing checks, and one controlled correction; provider adapters implement Ollama, Gemini, and an explicitly selected test mock.

```text
React/Vite dashboard
      │ Clerk bearer token when configured
      ▼
Express API ─────── PostgreSQL via Prisma
      │                        ▲
      └── BullMQ → Redis → JavaScript worker
```

## Project and script request/job flow

1. The dashboard submits a title/prompt with an idempotency UUID. With Clerk configured, it attaches the session bearer token.
2. Express validates the request, resolves the user, and scopes project/job queries to that user.
3. Prisma upserts the user, then creates the project and queued job in one PostgreSQL transaction.
4. The API adds a `generation.create` job to BullMQ using the persisted generation-job ID as the queue job ID, then returns `202` without waiting.
5. The project creation worker persists an infrastructure-check result. Script generation creates a separate `scripts.generate` BullMQ job and immediately returns the persisted job ID.
6. The worker calls only the configured LLM provider, validates structured output and timing, permits one correction pass for invalid output, and writes `GeneratedScript` plus `ScriptScene` rows in a transaction with the completed job result.
7. The web client polls the existing owner-scoped generation-job endpoint and fetches the owner-scoped script when complete.

Ollama, Gemini, and mock selection is explicit; a provider failure never silently switches. The mock is visibly test-only. The script flow shares the existing BullMQ queue and database job model. If Redis enqueue fails, the API persists a failed job and returns `503`. A transactional outbox/reconciliation loop is still needed for process crashes between DB commit and Redis submission.

## Repository layout

```text
apps/
  web/src/{components,pages,hooks,services,context,utils}
  api/src/{controllers,routes,middleware,services,config,utils}
  worker/src/{processors,queues,services,config}
packages/
  database/{prisma,src}
  ai-core/       (script workflow)
  ai-providers/  (Ollama, Gemini, test mock)
  video-engine/  (planned)
  shared/src
  config/        (planned)
infrastructure/ (deployment work deferred)
docs/
```

## Components and relationships

- **Web:** React/Vite, React Router, TanStack Query, Tailwind CSS v4, and JavaScript-compatible shadcn component conventions. `/dashboard` requires a Clerk session when the public key is configured. Local development without Clerk uses a clearly identified local account.
- **API:** Express 5 serves health/readiness, project/job routes, and authenticated script routes for generation, retrieval, project history, edits, regeneration, and approval. Zod validates environment and project input. Helmet, CORS, rate limiting, and Pino request logs are installed at the HTTP boundary. Clerk middleware plus `requireUser` are enabled in Clerk mode.
- **Database:** PostgreSQL stores users, projects, generation jobs, generated scripts and ordered scenes, executions, assets, videos, YouTube connections, and publishing jobs. Prisma 6 `prisma-client-js` provides the JavaScript client.
- **Queue/worker:** Shared queue names, retry defaults, and payload validation live in `packages/shared`. BullMQ retries failed jobs with exponential backoff. The worker has a reusable processor registry for the Phase 1 infrastructure check and Phase 2 script generation.
- **Local infrastructure:** root `docker-compose.yml` starts PostgreSQL 17 and Redis 7 with persistent local volumes and health checks.

## Planned agent workflow

Future research and storyboard steps can extend the current provider-independent `packages/ai-core` workflow. Keep deterministic validation outside the LLM, and add only reasoning agents when they provide clear value. Provider contracts/adapters stay in `packages/ai-providers`; rendering remains deferred to `packages/video-engine`. Persist stage outputs so retries resume from the first incomplete stage.

## Security and scale boundaries

- Never send Clerk secret keys, Google OAuth tokens, or provider secrets to the browser or logs.
- Clerk middleware verifies sessions but does not authorize API handlers by itself. Project/job routes call `requireUser` and scope database reads by owner; continue this pattern for future private routes.
- `AUTH_MODE=development` uses one explicit local user and must not be used in production. The API refuses production startup without Clerk credentials.
- OAuth fields are named as ciphertext. Encryption, rotation, and secret-manager integration are not implemented yet.
- Project and script requests use per-user idempotency keys and the persisted generation-job ID as BullMQ job ID. Add an outbox/reconciler before production generation load.
- Keep API, workers, PostgreSQL, Redis, and future storage independently deployable. Never make an HTTP request wait for FFmpeg or other long-running media work.

## Remaining risks

- Script generation uses the model’s existing knowledge and does not research or verify claims. Review factual content before publishing.
- Add database-backed authorization, idempotency, queue failure, and concurrency tests as the integration test suite grows.
- Define cancellation and recovery policies before accepting production generation load.
- Production topology, object storage, OAuth key management, monitoring, backups, and retention policies remain TODO.
