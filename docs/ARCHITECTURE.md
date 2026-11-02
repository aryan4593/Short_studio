# Architecture

## Current architecture

The repository is an npm-workspaces modular monolith with a separately runnable JavaScript worker. App source uses modern JavaScript ES modules (`.js`) and React JSX (`.jsx`); TypeScript is intentionally excluded. `packages/database` owns the Prisma schema and generated JavaScript client. `packages/shared` contains queue identifiers/defaults and validated queue payloads. Placeholder packages reserve AI orchestration, providers, video rendering, and shared config for later phases.

```text
React/Vite dashboard
      │ Clerk bearer token when configured
      ▼
Express API ─────── PostgreSQL via Prisma
      │                        ▲
      └── BullMQ → Redis → JavaScript worker
```

## Phase 1 request/job flow

1. The dashboard submits a title/prompt with an idempotency UUID. With Clerk configured, it attaches the session bearer token.
2. Express validates the request, resolves the user, and scopes project/job queries to that user.
3. Prisma upserts the user, then creates the project and queued job in one PostgreSQL transaction.
4. The API adds a `generation.create` job to BullMQ using the persisted generation-job ID as the queue job ID, then returns `202` without waiting.
5. The worker validates the payload, reads the persisted job, verifies its project, updates progress/status, and writes an infrastructure-check result.
6. The dashboard polls the owner-scoped status endpoint and projects list until the job reaches a terminal state.

The infrastructure-check is deterministic and uses the real database/queue/worker path. It does not invoke AI or claim to create script/video content. If Redis enqueue fails, the API persists the job as failed and returns `503`. A transactional outbox/reconciliation loop is still needed to recover a process crash between database commit and queue submission.

## Repository layout

```text
apps/
  web/src/{components,pages,hooks,services,context,utils}
  api/src/{controllers,routes,middleware,services,config,utils}
  worker/src/{processors,queues,services,config}
packages/
  database/{prisma,src}
  ai-core/       (planned)
  ai-providers/  (planned)
  video-engine/  (planned)
  shared/src
  config/        (planned)
infrastructure/ (deployment work deferred)
docs/
```

## Components and relationships

- **Web:** React/Vite, React Router, TanStack Query, Tailwind CSS v4, and JavaScript-compatible shadcn component conventions. `/dashboard` requires a Clerk session when the public key is configured. Local development without Clerk uses a clearly identified local account.
- **API:** Express 5 serves health/readiness endpoints, `GET/POST /api/projects`, and `GET /api/generation-jobs/:jobId`. Zod validates environment and project input. Helmet, CORS, rate limiting, and Pino request logs are installed at the HTTP boundary. Clerk middleware plus `requireUser` are enabled in Clerk mode.
- **Database:** PostgreSQL stores users, projects, generation jobs/executions, assets, videos, YouTube connections, and publishing jobs. Prisma 6 `prisma-client-js` provides the JavaScript client.
- **Queue/worker:** Shared queue names, retry defaults, and payload validation live in `packages/shared`. BullMQ retries failed jobs with exponential backoff. The worker has a reusable processor registry; its only registered Phase 1 processor is the infrastructure check.
- **Local infrastructure:** root `docker-compose.yml` starts PostgreSQL 17 and Redis 7 with persistent local volumes and health checks.

## Planned agent workflow

Later generation stages should be deterministic where possible and isolated as reusable services/processors. Reasoning agents should be limited to research, scripting, and storyboard decisions. Provider interfaces/mocks belong in `packages/ai-providers`; orchestration belongs in `packages/ai-core` (LangGraph.js only where useful); rendering belongs in `packages/video-engine`. Persist stage outputs so retries resume from the first incomplete stage.

## Security and scale boundaries

- Never send Clerk secret keys, Google OAuth tokens, or provider secrets to the browser or logs.
- Clerk middleware verifies sessions but does not authorize API handlers by itself. Project/job routes call `requireUser` and scope database reads by owner; continue this pattern for future private routes.
- `AUTH_MODE=development` uses one explicit local user and must not be used in production. The API refuses production startup without Clerk credentials.
- OAuth fields are named as ciphertext. Encryption, rotation, and secret-manager integration are not implemented yet.
- Phase 1 uses per-user idempotency keys and the persisted generation-job ID as BullMQ job ID. Add an outbox/reconciler before production generation load.
- Keep API, workers, PostgreSQL, Redis, and future storage independently deployable. Never make an HTTP request wait for FFmpeg or other long-running media work.

## Remaining risks

- Add database-backed tests for ownership isolation, idempotency conflicts, queue failures, and worker retries.
- Define cancellation and recovery policies before accepting real generation jobs.
- Production topology, object storage, OAuth key management, monitoring, backups, and retention policies remain TODO.
