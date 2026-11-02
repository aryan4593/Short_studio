# Development Handoff

Update this document when work starts, pauses, or finishes so another agent can continue. Never put secrets here.

## Current objective

Finish local verification for Phase 2 asynchronous AI script generation and preserve the existing workflow. Do not start Phase 3 media generation.

## Latest debugging result

- Queried the user's reported local job `cmvz2x4rx0001nbxx7x6f7mhh`: it was `FAILED` with `SCRIPT_GENERATION_INVALID`, because Gemini returned invalid hashtag syntax after the one correction attempt. API readiness was healthy (`database=ok`, `redis=ok`). The workflow now normalizes generated hashtags deterministically before schema validation and the Gemini schema/prompt now include the format rule. The failed job itself remains failed; the user must submit a new generation request to exercise the code change.
- New job `cmvz3ksc20001nbdupy2u4jjs` is `ACTIVE` with DB progress 10 and no error as of 2026-11-02 10:13 UTC, about 3m47s after starting. API/DB/Redis are healthy. Process inspection found two dev stacks: one older stack is suspended; the newer stack owns ports 4000/5173 and has a live worker. The configured provider request timeout is 120s with two retries, so a slow/hung provider request can keep the job active for up to six minutes per generation pass. Progress updates during provider execution are currently written to BullMQ but not reflected in the database polled by the UI.
- A live Gemini minimal generation request using the configured key returned `OK` in 1.9s; no other provider key is needed for the observed failure. The new job later failed because Gemini returned scene durations totaling 43 rather than the requested 45. The workflow now normalizes scene timing when the expected scene count is present, in addition to hashtag formatting, and the prompt specifies even duration distribution. Mocked tests, lint, and format checks pass.
- Latest slow request `cmvz4fja00005nbgjamjv93d8` was still `ACTIVE`, attempt 2, after the first worker attempt exhausted its provider call retries. Safe inspection of `.env` values showed the effective `LLM_PROVIDER` was `ollama`: the file had duplicate provider assignments and the later value overrode Gemini. Removed the stale Ollama override; effective config is now Gemini with a key present. The running worker still has its old in-memory config and must be restarted once for the setting to take effect. Do not print or store `.env` secrets.
- Following the worker restart, Gemini returned HTTP 400 for job `cmvz4tex50001nb26yt0epwjo`. Root causes in schema handling: Gemini rejects `additionalProperties`, and the adapter recursively treated the `properties` map as a schema and stripped field names. The adapter now omits `additionalProperties` and unsupported `pattern`/length constraints, and maps each property schema while preserving names. Mock tests assert all required fields survive. A full-schema request with a one-token output cap returned HTTP 200 from Gemini. `npm test`, lint, and format checks pass. The active worker reloaded the fixed code; a new job is required for end-to-end generation.

## Completed work

- Implemented Ollama, Gemini and explicitly selected deterministic mock providers, plus a Zod-validated script workflow with timing/quality checks and one correction pass.
- Added a deterministic prompt optimization layer that prepares a detailed writing brief and scene arc between input validation and the existing LLM call; this adds no provider call or API cost.
- Enhanced provider support: Gemini is now the default; added GroqCloud and OpenRouter OpenAI-compatible adapters, bounded exponential retries for 429/5xx/timeouts, immediate 401/403 errors, and mocked provider API tests. Ollama is constructed only when explicitly selected. API keys remain worker-side.
- Added generated-script/scene Prisma models and additive migration; owner-scoped async generate/read/list/edit/regenerate/approve APIs; BullMQ processing and idempotent persistence.
- Added script configuration, job progress, history and editor screens. Phase 1 project and infrastructure-check flows remain in place.
- Added provider, schema/quality, API/auth/ownership, worker and optional HTTP→queue→worker→database integration tests; updated setup and architecture documentation.

## Current implementation status

Phase 1 was confirmed working by the user. Phase 2 implementation is complete. `npm test` (including mocked provider API, error/retry, workflow, API, and worker tests), `npm run lint`, and `npm run format:check` pass. Earlier checks for web build, Prisma client generation, and schema validation passed. The DB/Redis-backed integration test and live cloud provider requests have not been run. Environment versions observed: Node.js 22.22.1, npm 9.2.0 (below documented minimum 10.8), Docker Compose v5.6.1.

## Incomplete work

- Run `npm run test:integration` after applying the Phase 2 migration with PostgreSQL and Redis available.
- Optionally run a local Ollama or configured Gemini request; deterministic provider tests already pass.
- Do not implement Phase 3 media generation until explicitly requested.

## Known bugs / limitations

- npm 9.2.0 is available in this execution environment while the project documents npm >=10.8.0.
- Local loopback/network calls are blocked in the workspace sandbox, so integration and live-provider tests could not be run here.
- The frontend production bundle emits Vite's advisory warning because the main JS chunk is about 663 kB; build succeeds.
- Scripts rely on model knowledge; there is no research/fact-checking stage in this phase.

## Important technical decisions

- Use JavaScript ES modules/JSX per project owner requirement; no TypeScript.
- Use Prisma 6 `prisma-client-js` so the generated runtime client is JavaScript while schema stays `.prisma`.
- Phase 2 performs script generation only; media generation, TTS, FFmpeg and publishing remain deferred.
- Provider selection is explicit (`LLM_PROVIDER`); a provider failure never silently switches to another provider.
- Existing Phase 1 databases without migration history must be verified and baselined before `db:deploy`; never reset them to apply migrations.
- See `docs/decisions/` for architectural decision records.

## Files modified

- Root workspace/config: `package.json`, `.gitignore`, `.env.example`, `docker-compose.yml`, `eslint.config.js`, `.prettierrc.json`, `README.md`.
- `apps/web/`, `apps/api/`, `apps/worker/` JavaScript sources and package manifests.
- `packages/database/`, `packages/shared/`, planned-package READMEs under `packages/`, and `infrastructure/README.md`.
- `AGENTS.md`, `HANDOFF.md`, `TASKS.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/DEVELOPMENT.md`.

## Checks executed and results

- `npm test` — passed (4 test files; provider, workflow, API and worker tests).
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `npm run build` — passed; Vite emitted the main-chunk advisory noted above.
- `npm run db:generate` and Prisma schema validation — passed.
- Provider enhancement: `npm test` — passed with mocked provider responses; `npm run lint` — passed; `npm run format:check` — passed.
- Hashtag failure fix: `npm test`, `npm run lint`, and `npm run format:check` — passed. Live generation has not been retried to avoid consuming the user's cloud API credits.
- Scene timing normalization: `npm test`, `npm run lint`, and `npm run format:check` — passed. Live Gemini connectivity tested with a minimal prompt at the user's request; full script generation has not been resubmitted.
- Prompt optimization: `npm test` — passed with deterministic optimizer and workflow prompt-inclusion tests; `npm run lint` — passed; `npm run format:check` — passed.
- Migration SQL was created but not applied. DB/Redis integration and live Ollama/Gemini calls were not run.

## Exact next steps

1. Set up Node/npm plus PostgreSQL and Redis locally, preserving the existing Phase 1 database.
2. For an existing Phase 1 DB without migration history, verify the baseline tables, run `npm run db:baseline:phase1`, then `npm run db:deploy`; for a fresh DB, run `npm run db:migrate`.
3. Run `npm run test:integration` to verify HTTP→BullMQ→mock provider→PostgreSQL→HTTP retrieval.
4. Configure `LLM_PROVIDER=ollama` and `OLLAMA_MODEL` (with Ollama running), or select Gemini with a server-side key, then try the UI.
5. Keep work within Phase 2; do not start media generation.

## Last updated

2026-11-02 (Asia/Kolkata date)
