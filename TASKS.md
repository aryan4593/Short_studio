# Task Tracker

Keep this list synchronized with `HANDOFF.md`. Priorities: `P0` urgent/blocking, `P1` high, `P2` normal, `P3` low. List dependencies explicitly.

## Pending

- [ ] **P2 — Verify hosted Clerk auth and cross-account isolation.** Dependencies: Clerk development keys and a running local stack.
- [ ] **P2 — Implement Phase 3 media providers/TTS.** Dependencies: Phase 2 complete; provider pricing and licensing review.
- [ ] **P3 — Decide production deployment, storage, OAuth encryption/key rotation, observability, and retention policies.** Dependencies: deployment and product requirements.

## In progress

- [ ] **P1 — Run Phase 2 DB/Redis integration verification locally.** Dependencies: PostgreSQL and Redis running, Phase 2 migration applied. `npm test`, lint, formatting, build, Prisma generation, and schema validation already pass in the workspace.

## Completed

- [x] **P2 — Establish persistent cross-agent project context.** Dependencies: None.
- [x] **P1 — Implement the Phase 1 JavaScript monorepo foundation.** Dependencies: None. Includes dashboard/project creation, Clerk wiring, owner-scoped API, Prisma persistence, PostgreSQL/Redis Compose, BullMQ submission, worker processor, and smoke script.

- [x] **P1 — Verify Phase 1 runtime locally.** Dependencies: Node.js, Docker Compose, local setup. User confirmed the dashboard and infrastructure are working.
- [x] **P1 — Implement Phase 2 script generation.** Dependencies: Phase 1 complete. Includes explicit Ollama/Gemini/mock adapters, structured output and quality checks, Prisma persistence/migration, async queue, owner-scoped APIs, edit/regenerate/approve UI, deterministic tests, and docs.
- [x] **P1 — Add cloud LLM provider options to Phase 2.** Dependencies: Existing Phase 2 provider abstraction. Gemini is default; add GroqCloud/OpenRouter adapters, retain explicitly selected Ollama and mock, add bounded retries and mocked API tests.
- [x] **P2 — Prevent model hashtag formatting from failing script validation.** Dependencies: Phase 2 generation workflow. Normalize generated hashtag syntax before schema validation and reinforce the constraint in provider prompts/schema.
- [x] **P2 — Add a deterministic prompt optimization layer.** Dependencies: Phase 2 script generation. Convert validated request settings into a creative brief and scene arc before provider invocation, with no additional model call.
- [x] **P1 — Fix Gemini structured-output schema rejection.** Dependencies: Gemini API 400 investigation. Omit unsupported regex schema constraints from provider payload while retaining local validation and normalization.

## Blocked

None.
