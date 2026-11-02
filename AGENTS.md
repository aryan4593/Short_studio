# Shared Agent Instructions

## Project overview

Shorts Studio is a JavaScript monorepo foundation for a SaaS that will create and publish reviewed YouTube Shorts. The stack is React/Vite/JSX, Tailwind CSS, shadcn-compatible components, React Router, TanStack Query, Node.js/Express ES modules, Clerk, PostgreSQL/Prisma, Redis/BullMQ, ESLint, and Prettier. **Phases 1 and 2 are implemented.** Script generation and review are in scope; media generation, rendering, and publishing remain future work.

## Start here

Before starting any task, read [HANDOFF.md](HANDOFF.md) for current work and [TASKS.md](TASKS.md) for priorities and dependencies. Then inspect the relevant code and documentation; update shared context when verified facts or task status change.

## Repository layout

- `apps/web`: React dashboard (`src/components`, `pages`, `hooks`, `services`, `context`, `utils`).
- `apps/api`: Express REST API (`src/controllers`, `routes`, `middleware`, `services`, `config`, `utils`).
- `apps/worker`: JavaScript BullMQ processors (`src/processors`, `queues`, `services`, `config`).
- `packages/database`: native Prisma schema and shared database client.
- `packages/shared`: cross-app queue contracts/defaults.
- `packages/ai-core`, `ai-providers`, `video-engine`, `config`: reserved for later phases.
- `infrastructure`: deployment work; local PostgreSQL/Redis are in root `docker-compose.yml`.
- `docs/`: architecture, API, database, development, decision records, and session logs.

## Working practices

- Use modern JavaScript ES modules (`.js`) and JSX (`.jsx`) throughout. Do not add TypeScript source or TypeScript-specific configuration. Keep Prisma schemas in `.prisma`.
- Follow nearby conventions; use JSDoc for non-obvious objects, provider contracts, and job payloads.
- Validate untrusted request data and runtime configuration with Zod. Keep handlers thin and use services for domain operations.
- Never block HTTP requests on generation/rendering. Persist job/stage state and make queue processors idempotent before accepting long-running work.
- Preserve user changes; avoid unrelated changes and dependencies. Explain why a new dependency is needed in the project docs.

## Security and architecture

Never expose credentials or OAuth tokens to the browser or logs. Private project/job API routes require authentication and scope every data operation by owner; preserve this pattern for new routes; Clerk middleware verifies sessions but does not automatically authorize handlers. Store OAuth credentials only as ciphertext and implement managed key rotation before enabling OAuth. Keep providers behind shared JavaScript contracts and prefer deterministic code when reasoning is unnecessary.

## Build and verification

Run `npm test`, `npm run test:integration` when PostgreSQL/Redis are available, and the documented build/lint/format/migration commands. `npm run smoke` checks the Phase 1 infrastructure flow. Report exact checks and outcomes in `HANDOFF.md`; do not claim an integration or provider test passed unless it ran. No browser automation suite exists.

## Shared context

All agents use these root files and `docs/` as common project memory. Keep `HANDOFF.md` current when work is started, paused, or completed; keep task states synchronized with `TASKS.md`; record durable technical decisions and session summaries in their respective folders.
