# Architecture

## Current architecture

The repository is an npm-workspaces modular monolith with a separately runnable JavaScript worker. App source uses modern JavaScript ES modules (`.js`) and React JSX (`.jsx`); TypeScript is intentionally excluded. `packages/database` owns the Prisma schema and generated JavaScript client. `packages/shared` contains queue identifiers/defaults and validated queue payloads. The AI core owns script generation/quality checks and a provider-independent visual planner with a strict composition schema and extensible template/style registries. Provider adapters implement Gemini, GroqCloud, OpenRouter, optional Ollama, and an explicitly selected test mock.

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

## Visual planning flow (Phase 3A)

1. An owner approves a script, then requests visual planning with a registered style. The API checks script ownership and approval, creates queued composition placeholders and a generation job in a transaction, and adds `visuals.plan` to the existing BullMQ queue.
2. The worker loads the approved script and ordered scene context, calls the selected provider once for the whole video (or only the target scene when regenerating), validates each strict Zod composition, and stores the result per scene.
3. The planner prompt is provider-independent and describes the topic as the basis for visual choices. Device and software visuals are optional; supported typography, illustrations, diagrams, charts, maps, timelines, objects, and environments can be selected from registered templates. Gemini receives JSON mode plus a compact output contract with exact nested field shapes and a valid composition example; the full composition schema is enforced locally with Zod to avoid sending an overly complex provider schema. Malformed output gets bounded correction attempts, advancing through configured providers when available.
4. The owner-scoped API supports retrieval, scene regeneration, validation, and editing. The editor displays the selected template, rationale, elements, and animation instructions as JSON. No HTML/CSS/JavaScript or executable animation code is accepted, and this phase does not render animation or fetch media.

Ollama, Gemini, GroqCloud, OpenRouter, and mock selection is explicit. Provider failover is disabled unless an ordered fallback is configured; the Groq-to-Gemini chain tries Groq credentials in order before Gemini. The mock is visibly test-only. The script flow shares the existing BullMQ queue and database job model. If Redis enqueue fails, the API persists a failed job and returns `503`. A transactional outbox/reconciliation loop is still needed for process crashes between DB commit and Redis submission.

## Repository layout

```text
apps/
  web/src/{components,pages,hooks,services,context,utils}
  api/src/{controllers,routes,middleware,services,config,utils}
  worker/src/{processors,queues,services,config}
packages/
  database/{prisma,src}
  ai-core/       (script and visual-planning workflows)
  ai-providers/  (Gemini, GroqCloud, OpenRouter, optional Ollama, test mock)
  video-engine/  (planned)
  shared/src
  config/        (planned)
infrastructure/ (deployment work deferred)
docs/
```

## Components and relationships

- **Web:** React/Vite, React Router, TanStack Query, Tailwind CSS v4, and JavaScript-compatible shadcn component conventions. `/dashboard` requires a Clerk session when the public key is configured. Local development without Clerk uses a clearly identified local account.
- **API:** Express 5 serves health/readiness, project/job routes, and authenticated script and visual-composition routes. Private handlers scope script, scene, and composition operations to the caller. Zod validates requests. Helmet, CORS, rate limiting, and Pino request logs are installed at the HTTP boundary.
- **Database:** PostgreSQL stores users, projects, generation jobs, generated scripts/scenes, JSON visual compositions, executions, assets, videos, YouTube connections, and publishing jobs. Prisma 6 `prisma-client-js` provides the JavaScript client.
- **Queue/worker:** Shared queue names, retry defaults, and payload validation live in `packages/shared`. BullMQ retries failed jobs with exponential backoff. The worker registry handles infrastructure checks, script generation, and visual planning.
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
