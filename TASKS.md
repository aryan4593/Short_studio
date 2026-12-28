# Task Tracker

Keep this list synchronized with `HANDOFF.md`. Priorities: `P0` urgent/blocking, `P1` high, `P2` normal, `P3` low. List dependencies explicitly.

## Pending

- [x] **P2 — Start PostgreSQL/Redis, apply Phase 3B/4 migrations, and verify full stack end-to-end.** Dependencies: PostgreSQL & Redis running locally. Applied all 5 Prisma migrations to PostgreSQL 18 (`shorts_dev`), started portable Redis 8.12.2 (`PONG`), and verified Phase 2/3A DB+Redis integration tests (`2/2`).
- [ ] **P2 — Verify hosted Clerk login and cross-account isolation.** Local Clerk is enabled and anonymous access checks passed. Requires two signed-in test accounts.
- [ ] **P2 — Compare local narrator voices and add editorial audio controls.** Benchmark Kokoro against the current Piper voice with the same scripts before changing the default. Align spoken-word timing where needed.
- [ ] **P2 — Add shot uploads and benchmark local generation for custom visuals.** Evaluate local image generation and short image-to-video clips on the 4 GB RTX 3050 before choosing which models to integrate.
- [ ] **P3 — Implement Phase 5 YouTube OAuth & publishing.** Dependencies: Google OAuth app credentials and encrypted token storage/rotation.
- [ ] **P3 — Decide production deployment, storage, OAuth encryption/key rotation, observability, and retention policies.** Dependencies: deployment and product requirements.

## In progress

- None.

## Completed

- [x] **P1 — Continue storyboard generation when primary stock is unavailable.** Use an illustration for the affected scene and identify illustrated scenes in the result.

- [x] **P1 — Improve storyboard recovery after missed stock searches.** Shorten fallback searches, handle graphic end cards, track missing shots per scene, and support exact Wikimedia file titles in Openverse mode.

- [x] **P1 — Improve Short visuals and pacing.** Added storyboard planning, stock metadata and local CLIP ranking, scene preview and replacement, and multi-shot FFmpeg rendering. Verified the running editor and an isolated 1080×1920 export.

- [x] **P1 — Keep video media preparation working when licensed stock visuals are unavailable.** Broaden Commons searches, accept CC0/PD images, switch failed stock sourcing to Canvas animations, and use a deterministic visual if the animation LLM fails. Verified unit, integration, build, lint, and live worker startup. Existing failed jobs need a new Refresh media request.

- [x] **P1 — Recover web images when Openverse reaches its anonymous search limit.** Added Wikimedia Commons fallback, a cached cooldown, a regression test and corrected the media warning.

- [x] **P1 — Enable real web sourced visuals locally.** Set Openverse in the local environment, restarted and verified the worker, downloaded live images, and improved the media refresh panel.

- [x] **P1 — Generate a random video with optional genre or preferences.** Reused the script and video jobs. Verified AI idea selection, saved prompts, duplicate requests, review mode and an isolated MP4 render.

- [x] **P2 — Set up Ponytail for coding tasks in this workspace.** Added `.agents/skills/ponytail/SKILL.md`, linked it from `AGENTS.md`, and validated repository-scope Codex discovery.
- [x] **P1 — Redesign Shorts Studio and add one-click video generation.** Verified background rendering, optional review, project search and video preview.
- [x] **P1 — Implement Phase 4 FFmpeg 1080×1920 video rendering.** Dependencies: Phase 3A/3B compositions, TTS audio, and subtitles. Added `packages/video-engine` (FFmpeg scene filtergraph composer, ASS subtitle burning, `ffprobe` quality checks, SVG renderer), `20261212000400_phase4_video_rendering` migration, owner-scoped `/api/scripts/:scriptId/videos` API with Range streaming, `videoRenderProcessor`, web `VideoRenderPanel` preview/download UI, and a real FFmpeg render verification test.
- [x] **P1 — Implement Phase 3B media sourcing, TTS voiceover, and subtitle generation.** Dependencies: Phase 3A visual compositions and `GeneratedAsset` schema. Added additive migration `20261212000300_phase3b_media_assets`, path-safe local storage (`packages/shared/src/storage.js`), `MockMediaProvider`/`PexelsMediaProvider`, `MockTTSProvider`/`PiperTTSProvider` + RIFF WAV parser, deterministic VTT/SRT subtitle aligner, composition asset resolver, owner-scoped `/api/scripts/:scriptId/media` endpoints, `mediaPrepareProcessor`, dashboard `MediaAssetsPanel`, and deterministic unit tests.
- [x] **P1 — Add exponential backoff for transient provider errors.** Dependencies: User reports bursts of 500/rate-limit errors. Retry transient provider failures after 1s, 2s, and 4s by default; honor longer provider cooldowns/request pacing; do not retry permanent errors or exhausted daily quota. Add retry timing tests and update local/example config and docs.
- [x] **P1 — Troubleshoot slow all-scenes generation.** Dependencies: Live visual-planning job showed only two of six scenes ready after six attempts. Reduce duplicated prompt context, keep correction requests on the provider that succeeded, stop retrying exhausted free daily quota, and persist/log per-scene progress. Unit tests, lint, format, and diff checks pass. Existing failed job retains completed scenes; no new live generation was started.
- [x] **P1 — Fix scene regeneration validation failures that looked like no response.** Dependencies: Recent requests failed on rationale length and unexplained adjacent-template repetition while API/DB/Redis remained healthy. Bound long rationales, annotate repeats with a concise continuity explanation, clarify the prompt constraints, and add regression coverage. Full unit suite, lint, format, and diff checks pass.
- [x] **P1 — Refine Phase 3A composition quality and validation (Phase 3A.1).** Dependencies: Phase 3A visual planner. Add deterministic config-to-element ownership for all 12 templates; richer prompting, backgrounds/layers/assets, animation/camera schemas, scene-level validation, schema 1.0 compatibility, and regression coverage. No renderer/media providers added.
- [x] **P1 — Resume visual planning after temporary provider outages.** Dependencies: Gemini returned HTTP 503 after some scene compositions were saved. Retry transient provider failures with delayed BullMQ attempts, preserve READY scenes during a whole-plan retry, and process only unfinished scenes.
- [x] **P1 — Handle omitted script metadata fields.** Dependencies: Model output omitted `callToAction`, `description`, and `hashtags`, causing the generated script to fail after its only correction attempt. Complete missing fields deterministically before strict validation; honor CTA configuration and add regression coverage.
- [x] **P1 — Debug and fix live visual-planning failures.** Dependencies: User-reported Gemini 503/timeouts and Groq rate limits. Root causes verified: stale Gemini-only worker config, full-script request above Groq's 8,000 TPM limit, and requests continuing without honoring rate-limit cooldowns. Make development `.env` authoritative in worker config; generate scenes sequentially, persist partial success, rotate Groq credentials per scene, honor provider cooldowns on bounded retries, and normalize unsupported decorative template elements before strict validation. Live API/queue verification completed all six scenes, each READY; editor route returned HTTP 200. Focused provider, planner and worker tests passed.
- [x] **P1 — Pace LLM requests and alternate Groq keys.** Dependencies: User-reported 503s/rate limits. Add configurable inter-request spacing, round-robin starting Groq credentials, optional second Groq model, safe route labels in worker logs, and safe effective-config startup logging. Syntax/format checks and live Groq key rotation/planner diagnostics passed.
- [x] **P1 — Configure explicit Groq key and Gemini failover.** Dependencies: User-selected provider order. Try Groq key 1, Groq key 2, then Gemini; keep credentials worker-side and make per-provider retries configurable.
- [x] **P1 — Reduce Gemini latency and retry amplification.** Dependencies: Gemini 429/slow-job reports. Default Gemini 3 thinking to low, serialize worker jobs by default, and prevent BullMQ from repeating a provider request after its bounded provider retries are exhausted. Local configuration updated; automated and live provider verification not run.
- [x] **P2 — Establish persistent cross-agent project context.** Dependencies: None.
- [x] **P1 — Implement the Phase 1 JavaScript monorepo foundation.** Dependencies: None. Includes dashboard/project creation, Clerk wiring, owner-scoped API, Prisma persistence, PostgreSQL/Redis Compose, BullMQ submission, worker processor, and smoke script.

- [x] **P1 — Verify Phase 1 runtime locally.** Dependencies: Node.js, Docker Compose, local setup. User confirmed the dashboard and infrastructure are working.
- [x] **P1 — Implement Phase 2 script generation.** Dependencies: Phase 1 complete. Includes explicit Ollama/Gemini/mock adapters, structured output and quality checks, Prisma persistence/migration, async queue, owner-scoped APIs, edit/regenerate/approve UI, deterministic tests, and docs.
- [x] **P1 — Add cloud LLM provider options to Phase 2.** Dependencies: Existing Phase 2 provider abstraction. Gemini is default; add GroqCloud/OpenRouter adapters, retain explicitly selected Ollama and mock, add bounded retries and mocked API tests.
- [x] **P2 — Prevent model hashtag formatting from failing script validation.** Dependencies: Phase 2 generation workflow. Normalize generated hashtag syntax before schema validation and reinforce the constraint in provider prompts/schema.
- [x] **P2 — Add a deterministic prompt optimization layer.** Dependencies: Phase 2 script generation. Convert validated request settings into a creative brief and scene arc before provider invocation, with no additional model call.
- [x] **P1 — Fix Gemini structured-output schema rejection.** Dependencies: Gemini API 400 investigation. Omit unsupported regex schema constraints from provider payload while retaining local validation and normalization.
- [x] **P1 — Implement Phase 3A visual planner and composition schema.** Dependencies: Phase 2 script/provider foundation. Includes strict versioned Zod composition validation, extensible general-purpose template/style registries, Gemini-compatible structured output, async BullMQ generation, owner-scoped APIs, Prisma persistence, scene-specific regeneration, editor inspection UI, mocked tests, and applied additive migration.
- [x] **P1 — Verify Phase 3A persistence and regeneration.** Dependencies: local PostgreSQL/Redis. `npm test`, lint, formatting, build, Prisma validation/generation, and DB/Redis-backed Phase 2/3A integration tests pass.

## Blocked

None.
