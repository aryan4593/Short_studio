# Task Tracker

Keep this list synchronized with `HANDOFF.md`. Priorities: `P0` urgent/blocking, `P1` high, `P2` normal, `P3` low. List dependencies explicitly.

## Pending

- [ ] **P1 — Install and verify the Phase 1 foundation.** Dependencies: Node.js 22.12+, npm 10.8+, Docker Compose v2.
- [ ] **P2 — Verify Clerk sign-in/up with a development application.** Dependencies: Clerk development keys.
- [ ] **P2 — Verify per-user isolation and Clerk sign-in path with two development accounts.** Dependencies: Clerk development keys and a running local stack.
- [ ] **P2 — Implement Phase 2 Research, Script, and Storyboard workflows with provider adapters/mocks.** Dependencies: verified Phase 1 foundation.
- [ ] **P3 — Decide production deployment, storage, OAuth encryption/key rotation, observability, and retention policies.** Dependencies: deployment and product requirements.

## In progress

None.

## Completed

- [x] **P2 — Establish persistent cross-agent project context.** Dependencies: None.
- [x] **P1 — Implement the Phase 1 JavaScript monorepo foundation.** Dependencies: None. Includes dashboard/project creation, Clerk wiring, owner-scoped API, Prisma persistence, PostgreSQL/Redis Compose, BullMQ submission, worker processor, and smoke script.

## Blocked

None. Runtime verification is pending because the current environment lacks Node.js/npm; see `HANDOFF.md`.
