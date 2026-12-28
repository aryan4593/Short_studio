# Development Handoff

Update this document when work starts, pauses, or finishes so another agent can continue. Never put secrets here.

## Current objective

Phases 1, 2, 3A, 3A.1, 3B (media/TTS/subtitles), and 4 (FFmpeg 1080×1920 video rendering) are implemented. YouTube OAuth/publishing (Phase 5) remains deferred until requested.

## Current work

- Storyboard now uses a deterministic Canvas illustration for each scene whose primary stock search fails and keeps the scenes with successful stock matches. The result identifies illustrated scenes. Targeted replacement searches still report misses without replacing the existing visual. WSL verification passed 101 unit tests, three integration tests, lint, and web build. Repository-wide Prettier still reports 11 existing files.

- Improved storyboard recovery for the Kyoto test short. Deterministic fallback now uses focused stock keywords and routes end cards to animation. Missing-shot warnings are tracked by scene across replacements. Openverse mode also accepts exact licensed Wikimedia Commons file titles in the replacement field. WSL checks passed for 101 unit tests, three integration tests, lint and web build. The live project retained voiceover and captions, added the Kiyomizu Temple photo and a closing animation, and still has two unmatched scenes. No new export was created.

- Added Storyboard as the default for new Shorts with up to two stock shots per scene, scoped stock searches, optional local CLIP ranking, and ordered preview and replacement controls in the approved script editor. Automatic export stops when a scene has no matching primary shot. The updated WSL dev stack uses the existing database and has local CPU CLIP enabled. Browser verification confirmed the storyboard controls on the Japan script. See [the session log](docs/session-logs/2026-12-28-storyboard-video-quality.md).

- Fixed the missing headless browser in the running WSL worker. Installed Chrome for Testing and its required Linux libraries under `/home/hp/.local/share/shorts-studio/canvas-browser-OxXyjjvw`. The temporary checkout sets `CHROME_BIN_PATH` to that directory's `chrome` launcher, which supplies the library paths. Carry that setting forward when recreating the WSL startup environment. The worker restarted successfully, API readiness returned HTTP 200, and the Canvas renderer encoded a 1080×1920 MP4 with 30 frames at 30 FPS. The prior failed user job was left for manual retry.

- Started the development stack from a WSL snapshot of the current workspace using the existing portable PostgreSQL and Redis services. The dashboard and API readiness returned HTTP 200, PostgreSQL and Redis checks passed, and the worker reported ready with the configured Groq, Openverse and Piper providers. A temporary Piper launcher produced a WAV with the configured voice model. Workspace source changes require a fresh snapshot to appear in this running instance. No hosted generation job ran.

- Fixed stock-media searches that ended with “No licensed image was found on Wikimedia Commons.” Openverse now checks Commons when its own search has no match. Commons tries broader keywords and accepts CC0/PD license labels. If a stock provider still returns a `MEDIA_*` error (including no result, timeout, or rate limit), script-driven media preparation switches to the existing Canvas animation path. If its LLM fails, the deterministic Canvas visual is used. The live worker was restarted with Openverse selected and no active jobs. In the isolated WSL checkout, `npm test` passed 91/91, `npm run test:integration` passed 3/3, lint and web build passed, Prisma client generation succeeded, and five migrations were current. Repository-wide `npm run format:check` still flags 19 unrelated files; changed source files passed Prettier. The user's failed job needs a new Refresh media request. See [the session log](docs/session-logs/2026-12-27-stock-media-fallback.md).

- Fixed Openverse anonymous search exhaustion. The live API returned HTTP 429 with `anon_search` at 0/10 and a one-day Retry-After. The image provider now uses Wikimedia Commons licensed images after a 429 and skips further Openverse searches until that cooldown ends. A forced 429 downloaded a Commons JPEG with its source page and CC license. The worker was restarted, 14 targeted media tests, web build and lint passed. The placeholder warning text was corrected. The user's failed media job still requires a new Refresh media request.

- Set the ignored local `.env` to `MEDIA_PROVIDER=openverse` and restarted the live worker. Its startup report confirms Openverse, Groq and Piper. Direct provider checks downloaded real JPEGs for beach and garden searches from Wikimedia Commons and Flickr. The editor now defaults a script with mock placeholders to stock media when opened, labels clip preference accurately, and links retrieved assets to their source and license. Build passed and 13 targeted provider/processor tests passed. An authenticated refresh of the user's existing script has not been run.

- Completed random video and script generation. Leave the dashboard prompt empty or supply a genre, mood, audience or other preferences. The worker selects one of three AI-generated topic and prompt pairs, saves the choice before scripting, and reuses it on redelivery. See [the session log](docs/session-logs/2026-12-27-random-video.md).
- Verified in an isolated checkout with `npm test` (86/86), `npm run test:integration` (3/3), `node --test packages/video-engine/test/*.test.js` (5/5), `npm run build` with the public Clerk key, `npm run lint`, Prisma validate and migration status (five migrations current). `npm run smoke` passed against the isolated API. The repository-wide format check still flags 24 unrelated files. Changed files passed Prettier and `git diff --check`.
- Live Groq generated a sci-fi idea and prompt. Separately, a local mock AI run with Piper and FFmpeg returned a 27.1-second 1080×1920 H.264/AAC MP4 from an empty request. A genre-only request stopped at script review as intended. The local Clerk API rejected an anonymous random submission with 401. No interactive browser test or full hosted render ran.

- Enabled Clerk in the local development launcher and ignored root environment. Clerk's frontend and backend returned matching key IDs. The API restricts authorized parties to the configured web origin. Changing sessions resets the React Query cache and editor state. Development projects stay with `local_dev_user`.
- Verified public readiness (200), anonymous projects, scripts, jobs and generation (401) and invalid bearer tokens (401). In the isolated checkout, `npm test` passed 82/82, `npm run test:integration` passed 3/3, `npm run build` passed with and without the public Clerk key, and lint, Prisma validate and migration status passed. Repository-wide `npm run format:check` flagged existing files. Both changed app files passed Prettier. No interactive login, authenticated smoke test or two-account check was performed.

- Added the project-local Ponytail coding skill at `.agents/skills/ponytail/SKILL.md`, linked it from `AGENTS.md`, and verified Codex discovers it as an enabled repository skill. The skill frontmatter passed validation and Prettier formatting. The upstream plugin directory had no Ponytail listing, so the skill was installed directly from `DietrichGebert/ponytail` at revision `c01848810e995f356b91dfcf5d1d24fa8c5dda67`.

- Completed the creator dashboard and one-click video flow. Prompt or draft submissions run in one background job. Review is optional and publishing stays disabled. In an isolated checkout, npm test passed 82/82, npm run test:integration passed 3/3, video-engine tests passed 5/5, and build, lint, Prisma validate and migrate status passed. Verified a 1080×1920 H.264/AAC MP4 using mock scripts, Piper and FFmpeg. Hosted generation was not tested end to end.

- Added **AI custom code-driven Canvas animations** (`visualMode: "ai-animation"`):
  - `packages/ai-core/src/visual/animationPlanner.js`: synthesizes bespoke per-scene HTML5 Canvas 2D JavaScript animations (`planSceneCanvasAnimation`, `validateCanvasRenderBody`, `buildFallbackCanvasBody`) so topics like Graph BFS, algorithms, and science draw actual animated diagrams/queues/nodes synchronized to time `t`, with visual continuity across scenes and 1 bounded syntax/runtime repair retry.
  - `packages/video-engine/src/canvasRenderer.js`: renders deterministic 1080×1920 30 FPS Canvas animations via isolated headless Chrome/Edge (`default-src 'none'` CSP) piped directly into FFmpeg MP4 (`renderCanvasAnimationToMp4`).
  - `apps/worker/src/processors/mediaPrepareProcessor.js`: synthesizes TTS audio first in `ai-animation` mode so animations match exact spoken durations, renders custom `VIDEO_CLIP` MP4s (`provider: "ai-canvas"`), and repairs runtime errors automatically.
  - `apps/web/src/pages/scriptPages.jsx`: defaults `MediaAssetsPanel` to `AI custom animations (code-driven, explains any topic)`.
- Added script-driven (non-templated) media sourcing and cinematic MP4 rendering across `ai-providers`, `shared`, `worker`, `video-engine`, `api`, and `web`:
  - `PexelsMediaProvider` now implements `resolveVideo` (`/videos/search` portrait HD MP4 selection), `buildPexelsSearchQueries` (camera-jargon stripping and progressive fallback queries), and `excludeIds` deduplication across scenes; `PixabayMediaProvider` (`MEDIA_PROVIDER=pixabay` + `PIXABAY_API_KEY`) and keyless `OpenverseMediaProvider` (`MEDIA_PROVIDER=openverse`, no API key required) also support script-driven media preparation.
  - `mediaPrepareProcessor` now supports `visualMode: "auto" | "script-driven" | "template"` and `mediaPreference: "video-or-image" | "image-only"` without requiring Phase 3A `VisualComposition`s, saving `VIDEO_CLIP` assets when stock videos resolve (with `IMAGE` fallback).
  - `packages/video-engine/src/composer.js` now supports `renderMode: "auto" | "cinematic" | "template"`, full-bleed `VIDEO_CLIP` inputs (`-stream_loop -1`, `-map 0:v:0 -map 1:a:0`), 4-direction Ken Burns motion for scene `IMAGE`s, subtle subtitle-only bottom scrims in cinematic mode, and normalized `dynaudnorm` + `alimiter` voiceover audio.
  - `apps/web/src/pages/scriptPages.jsx` defaults `MediaAssetsPanel` to `script-driven` (`video-or-image`) and `VideoRenderPanel` to `cinematic` mode, previews `VIDEO_CLIP` assets inline, warns when `mock-media` placeholders are used, and makes Phase 3A `VisualPlannerPanel` optional/collapsible.
- Fixed a JSONB round-trip validation bug in `packages/ai-core/src/visual/compositionSchema.js` (`stableStringify`) and `templateElements.js`: `ProcessFlow` and `Timeline` nodes previously included `detail: undefined` in memory, which PostgreSQL JSONB stripped on write and caused `GET /visual-compositions` and `mediaPrepareProcessor` to fail with `Missing or mismatched template-owned element` when read back.
- Installed FFmpeg 9.1 (`Gyan.FFmpeg`) locally and created `.env` with safe local `mock` defaults so unit tests and builds run out of the box.
- Implemented Phase 4 FFmpeg video rendering (`packages/video-engine`):
  - Pure FFmpeg 1080×1920 / 30 FPS vertical scene composer (`drawbox`, `drawtext`, raster image overlays, ASS subtitle burning via `ass=subtitles.ass:fontsdir=.`, `libx264` + `aac` + `+faststart`) and `ffprobe` quality verification (`verifyRenderedVideo`).
  - Exported `renderCompositionToSvg` for vector scene inspection.
  - Database: extended `Video` with `userId`, `generatedScriptId`, `generationJobId`, `mimeType`, `sizeBytes`, `errorMessage` and additive migration `20261212000400_phase4_video_rendering`.
  - API & Worker: added `VIDEO_RENDER_JOB` (`video.render`), owner-scoped `/api/scripts/:scriptId/videos` (`POST /render`, `GET /`, `GET /:videoId/content` with HTTP Range support), and `videoRenderProcessor` in `apps/worker`.
  - Web: added `VideoRenderPanel` in `apps/web/src/pages/scriptPages.jsx` for triggering MP4 renders, polling job status, previewing `<video>` playback, and downloading MP4s.
- Implemented Phase 3B media sourcing, Piper/mock TTS, and deterministic VTT/SRT subtitle alignment:
  - Database: added `AssetStatus` enum and owner/script/scene/job tracking fields (`userId`, `generatedScriptId`, `scriptSceneId`, `generationJobId`, `assetKey`, `status`, `errorMessage`, `updatedAt`) to `GeneratedAsset` in `packages/database/prisma/schema.prisma` with additive migration `20261212000300_phase3b_media_assets`.
  - Shared: added `MEDIA_PREPARE_JOB` (`media.prepare`), `mediaPrepareJobPayloadSchema`, and path-safe `createLocalAssetStorage` in `packages/shared/src/storage.js`.
  - Providers: added `MediaProvider`/`TTSProvider`/`TranscriptionProvider` contracts, `MockMediaProvider`, `PexelsMediaProvider`, `MockTTSProvider`, `PiperTTSProvider`, and RIFF WAV encoder/parser (`packages/ai-providers/src/wav.js`).
  - AI Core: added `resolveCompositionAssets` (resolving `unresolved` image/background asset references in Schema 1.1 compositions to `stored` with `GeneratedAsset.id`) and deterministic `generateSceneSubtitleCues` + `formatSrt`/`formatVtt` in `packages/ai-core/src/media/`.
  - API & Worker: added owner-scoped `/api/scripts/:scriptId/media` (`POST /prepare`, `GET /`, `GET /assets/:assetId/content`) and `mediaPrepareProcessor` in `apps/worker`.
  - Web: added `MediaAssetsPanel` in `apps/web/src/pages/scriptPages.jsx` for preparing images/TTS/subtitles, playing scene WAV audio, downloading `.vtt`/`.srt`, and previewing resolved image assets.
  - Note: Phase 3B defaults `MEDIA_PROVIDER=mock` and `TTS_PROVIDER=mock` locally until `PEXELS_API_KEY` or `PIPER_MODEL_PATH` are configured; `prisma migrate deploy` has not been run yet because no Docker/PostgreSQL instance is running in this environment.

## Prior Phase 3A.1 work

- Updated provider retry pacing per user request: transient HTTP 429/5xx, request timeouts, and connection failures now default to three retries with 1s/2s/4s exponential delays. Provider `Retry-After` and the configured minimum request interval still take precedence when they require a longer wait; daily quota exhaustion and permanent HTTP errors stop without retry. Local `.env` and `.env.example` use the new settings, worker startup logs the effective retry base delay, and provider tests cover the exact schedule and quota behavior. Full unit tests, lint, formatting, and diff checks pass. Worker was restarted by Node watch after code changes; there were no queued/active database jobs before the settings change.
- Follow-up to the latency issue: verified API liveness/readiness and confirmed PostgreSQL/Redis are healthy. Recent scene regeneration requests were processed but rejected locally: one model rationale exceeded 300 characters, another repeated an adjacent template without an explicit rationale. Planner prompt now states the rationale length and adjacent-template rule; overlong rationales are bounded and repeated-template rationales receive a concise continuity explanation while composition quality guidance remains in the prompt. Regression tests, full unit suite, lint, formatting, and diff checks pass. No provider request was initiated during this follow-up.
- Investigated slow all-scenes generation using the active persisted job `cmw0j1zej000dnbia2qk3ff5i`: six queue attempts produced only two READY scenes. Groq reported an 8,141-token request against an 8,000 TPM limit; after removing duplicate whole-script narration from each single-scene prompt, two scenes completed. The remaining requests hit Gemini's exhausted free-tier daily request quota. Also fixed provider failover advancing after a successful response, which had routed schema-correction calls from Groq to Gemini unnecessarily. Daily quota exhaustion now stops BullMQ retries, prompt context is smaller, and each scene's progress/timing is logged and persisted. Unit tests/lint/format/diff checks pass. The failed job retains scenes 1–2; no new live provider generation was initiated.
- Completed Phase 3A.1 composition quality improvements. Schema 1.1 compiles template-owned elements from authoritative config, expands supported backgrounds/layers/assets/motion/camera, prompts for narrative-led richness, and validates bounds/text-fit/timing/template consistency. All 12 built-in template configs have change-detection tests; schema 1.0 remains compatible. `npm test`, lint, format check, and web build pass. No renderer or live media provider was added.
- Investigated repeated scene failures after adding delayed retry/resume. The local `.env` safely reports `LLM_PROVIDER=groq`, `LLM_FALLBACK_PROVIDER=gemini`, two Groq keys and a Gemini key configured, but the user's errors mention only Gemini, which does not match this provider chain. No app worker process is running in the inspected workspace at this point. Likely the reported requests came from a stale/different worker process or another environment; verify the worker startup log shows `provider=groq`, `fallbackProvider=gemini`, `groqKeysConfigured=2`, then submit a new scene retry. Do not reveal `.env` values or keys.
- Fixed partial visual-plan failure on transient provider outages: provider-chain HTTP 429/5xx, timeouts, and connection failures now remain retryable; visual jobs use six attempts with exponential 15-second backoff. Whole-plan resubmission preserves READY scenes, and the worker skips them while planning only missing/failed scenes. Worker retry-stage status also identifies visual planning correctly. Full unit tests, lint, formatting, and diff checks pass; no live Gemini request was made. A failed historical job needs a new “Generate all scenes” request to resume; READY scene JSON is retained.
- Fixed script generation failures caused by models omitting `callToAction`, `description`, or `hashtags`. Missing values are now completed deterministically from the request/title/hook before strict schema validation; the CTA respects `includeCallToAction` and `callToActionPreference`. Regression tests cover omitted fields and CTA settings. Script tests, lint, and format checks passed. A new generation job is required to retry an already failed job.
- Fixed live visual-planning failures. The local worker now loads root `.env` as authoritative in development (production environment variables retain precedence), and logs safe effective provider settings. Full-script composition generation now calls the planner sequentially per scene, reuses continuity metadata, persists each finished scene, and starts a fresh round-robin Groq key chain per scene. Groq 429 retries honor `Retry-After` and cooldowns reported in the error body. Decorative elements unsupported by their selected template are removed before strict final validation; manual composition validation remains strict.
- Fixed the visual planner's underspecified Gemini JSON contract after a job returned invalid nested fields (`background.style`, `asset.src`, `animation.type`, and camera aliases). The prompt now includes exact nested field shapes, enum choices, and a schema-valid composition example; strict Zod validation remains unchanged. For a configured provider chain, schema-invalid outputs advance to the next provider on a bounded correction call. Syntax/format checks passed; tests and live generation were not run.
- Confirmed live root causes from persisted jobs and provider responses: the earlier worker selected Gemini-only and Gemini returned 503/timeouts; after starting the corrected worker, Groq reported the all-scenes request at 8,490–9,307 tokens against an 8,000 TPM limit, and sequential generation later reached per-key TPM cooldowns. Local `LLM_MAX_RETRIES=1` now waits for the provider cooldown once before failing over. A live six-scene script was completed and validated through the API; all six compositions are READY and the editor route returns HTTP 200.

- Reduced Gemini latency and retry amplification after user-reported 429 delays: Gemini 3 defaults to low thinking, worker concurrency defaults to one, and exhausted provider errors no longer trigger another whole-job BullMQ retry. Local `.env` now sets these values explicitly. Restart the worker before evaluating; automated tests and live generation were not run for this adjustment.
- Phase 3A Visual Planner and Composition Schema is implemented. Strict schemas, extensible template/style registries, provider-independent planning, owner-scoped API, asynchronous worker persistence, UI inspection/regeneration, and mocked tests are in place.
- The additive `20261102000200_visual_compositions` migration was verified as the only pending migration and applied to the configured local database.

## Phase 3A verification result

- The full composition schema serialized to about 74 KB with deeply repeated element/animation unions, which can trigger Gemini 3.8 structured-schema complexity errors. Visual planning now uses Gemini JSON mode with a compact prompt contract and strict local Zod validation; composition schemas are not sent to the provider.
- The planner validates registered template/style IDs, per-template config, strict element/animation fields, scene IDs/durations, continuity style, and consecutive-template repetition rationale. Invalid responses receive bounded repair attempts; a configured provider chain advances between responses. Provider HTTP failures pass through after provider retries/failover.
- All private visual composition endpoints are mounted behind `requireUser` and scope operations by owner/script/scene. Scene regeneration schedules only the target scene and reuses available continuity/style metadata.
- `npm test`, `npm run lint`, `npm run format:check`, `npm run build`, Prisma generation/schema validation, and `npm run test:integration` passed. The integration suite exercised HTTP→BullMQ→mock LLM→PostgreSQL for Phase 2 and actual Phase 3A composition persistence, retrieval, and isolated scene regeneration. No paid API calls were made.
- Latest debugging checks: `node --test` passed the visual planner, worker processor, and provider test files (including a mocked 429 cooldown test); syntax checks passed. Live API job chain generated all six saved, schema-valid compositions: `IconAnimation`, `TitleReveal`, `IconAnimation`, `ProcessFlow`, `IconAnimation`, and `ClosingCTA`. The editor route at `http://localhost:5173/scripts/cmvz511hu0001nbcu2q60tyab` returned HTTP 200. Groq was used; Gemini was not needed for the successful scene regenerations.

## Prior Phase 2 debugging notes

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
- Implemented Phase 3A visual planning: strict versioned composition schema, general-purpose style-aware planner, 12 extensible templates across logical categories, six visual styles, Gemini JSON mode with strict local validation, per-scene JSON persistence, owner-scoped APIs, asynchronous BullMQ processing, composition inspection UI, and single-scene regeneration.
- Added mocked schema/planner/provider/API/worker tests plus PostgreSQL/Redis-backed Phase 3A persistence and regeneration integration coverage. Applied the additive VisualComposition migration locally.

## Current implementation status

Phases 1, 2, 3A, 3A.1, 3B, and 4 are implemented. All unit tests (76/76 across 14 suites, including a real FFmpeg 9.1 1080×1920 MP4 render + `ffprobe` check), ESLint, Prettier check, Prisma schema validation/generation/migration (`npm run db:deploy` applied all 5 migrations to local PostgreSQL 18), DB/Redis-backed Phase 2 & 3A integration tests (`2/2` against local Postgres + portable Redis 8.12.2), and web production build pass.

## Incomplete work

- YouTube OAuth/publishing (Phase 5) and production deployment hardening (Phase 6) remain out of scope until requested.

## Known bugs / limitations

- Groq keys in the same organization/project may share rate limits. A second key is useful for credential-specific failures but may not increase available quota.
- Groq keys in the same organization/project may share rate limits. A second key helps with credential-specific failures but may not increase available quota.
- Gemini 429 quota limits remain external to the application. The worker now serializes jobs and avoids retry multiplication, but a provider quota outage can still fail a job after bounded provider retries. Low thinking reduces reasoning effort and may modestly affect output quality.
- npm 9.2.0 is available in this execution environment while the project documents npm >=10.8.0.
- Local loopback/network calls are blocked in the workspace sandbox, so integration and live-provider tests could not be run here.
- The frontend production bundle emits Vite's advisory warning because the main JS chunk is about 663 kB; build succeeds.
- Scripts rely on model knowledge; there is no research/fact-checking stage in this phase.
- Visual plans are structured instructions only; registered templates do not have animation components or a preview renderer yet. Referenced image descriptions are not backed by an asset-generation or stock-media provider.
- The web UI inspects and regenerates compositions; validated composition edits are available through the API but there is no in-browser JSON editor yet.

## Important technical decisions

- Use JavaScript ES modules/JSX per project owner requirement; no TypeScript.
- Use Prisma 6 `prisma-client-js` so the generated runtime client is JavaScript while schema stays `.prisma`.
- Phase 2 performs script generation only; media generation, TTS, FFmpeg and publishing remain deferred.
- Phase 3A stores Zod-validated scene compositions as JSON and uses a central registry. It does not execute model-provided code or perform media/rendering work.
- Provider selection is explicit (`LLM_PROVIDER`); failover occurs only through an explicitly configured chain (`LLM_FALLBACK_PROVIDER`).
- Existing Phase 1 databases without migration history must be verified and baselined before `db:deploy`; never reset them to apply migrations.
- See `docs/decisions/` for architectural decision records.

## Files modified

- Root workspace/config: `package.json`, `.gitignore`, `.env.example`, `docker-compose.yml`, `eslint.config.js`, `.prettierrc.json`, `README.md`.
- `apps/web/`, `apps/api/`, `apps/worker/` JavaScript sources and package manifests.
- `packages/database/`, `packages/shared/`, planned-package READMEs under `packages/`, and `infrastructure/README.md`.
- `AGENTS.md`, `HANDOFF.md`, `TASKS.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/DEVELOPMENT.md`.

## Checks executed and results

- Storyboard quality work passed `npm test` (99/99), `npm run test:integration` (3/3), the video-engine FFmpeg suite (6/6), `npm run lint`, `npm run build`, `npm run db:generate`, Prisma schema validation and migration status, and `npm run smoke` in WSL. An isolated mock-provider HTTP-to-worker run returned a downloadable 1080×1920 MP4. A real local CLIP run ranked a red thumbnail above a blue thumbnail for the red-square query. The repository-wide format check still flags 11 existing files outside the storyboard changes. No live Pixabay or Pexels request ran because their keys are absent.

- All-scenes latency/failover fix: `npm test` — passed (7 test files); `npm run lint` — passed; `npm run format:check` — passed; `git diff --check` — passed. No new live provider request was made.
- Ponytail setup: skill validator — passed; Codex app-server skill discovery — Ponytail enabled at `.agents/skills/ponytail/SKILL.md`; isolated checkout `npm test` — passed (82/82); `npm run test:integration` — passed (3/3) with local mock providers; `npm run build` — passed; `npm run lint` — passed; Prisma validate and migration status — passed. The isolated checkout's format check reported 25 pre-existing formatting issues outside the Ponytail files. No live provider call was made.
- Scene validation non-response follow-up: API liveness and readiness returned healthy; DB/Redis checks passed. `npm test`, lint, format, and diff checks passed. No live provider request was made.
- Provider retry pacing: `npm test`, `npm run lint`, `npm run format:check`, and `git diff --check` passed. Tests assert 1s/2s/4s retries and no retry for exhausted daily quota. No live provider request was made.
- Phase 3A.1: `npm test` — passed (7 test files; includes 15 visual planning/schema tests); `npm run lint` — passed; `npm run format:check` — passed; `npm run build` — passed with the existing Vite bundle-size advisory. No integration/database or live provider test was run.
- Visual-plan resume regression: focused API/worker tests passed.
- Script missing-field regression: focused script tests passed.
- Latest combined verification: `npm test` — passed (7 test files); `npm run lint` — passed; `npm run format:check` — passed; `git diff --check` — passed. No live Gemini request was made.
- `npm test` — passed (7 test files; includes mocked visual planner/schema/provider/API/worker tests).
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `npm run build` — passed; Vite emitted the main-chunk advisory noted above.
- `npm run db:generate`, Prisma schema validation, and formatting — passed.
- `npm run db:deploy` — applied `20261102000200_visual_compositions` after Prisma confirmed it was the only pending migration.
- `npm run test:integration` — passed both HTTP→BullMQ→mock LLM→PostgreSQL flows, including Phase 3A whole-script persistence/retrieval and independent scene regeneration.
- Provider enhancement: `npm test` — passed with mocked provider responses; `npm run lint` — passed; `npm run format:check` — passed.
- Hashtag failure fix: `npm test`, `npm run lint`, and `npm run format:check` — passed.
- Scene timing normalization: `npm test`, `npm run lint`, and `npm run format:check` — passed. Live Gemini connectivity tested with a minimal prompt at the user's request; full script generation has not been resubmitted.
- Prompt optimization: `npm test` — passed with deterministic optimizer and workflow prompt-inclusion tests; `npm run lint` — passed; `npm run format:check` — passed.
- Earlier Phase 3A mocked tests use no paid calls. This latest user-requested runtime verification did make live Groq calls; a minimal Gemini diagnostic timed out, but Gemini was not used for the final successful scenes.

## Exact next steps

1. Run `npm run dev` (ensure portable Redis is running if rebooted) and open `http://localhost:5173/dashboard` to create a project, generate/approve a script, plan visuals, prepare media/TTS/subtitles, and render a 1080×1920 MP4.
2. Add `PEXELS_API_KEY` or `PIPER_MODEL_PATH` in `.env` when switching Phase 3B from `mock` to real stock media / neural voiceover.
3. Proceed to Phase 5 (YouTube OAuth & publishing) when ready.

## Last updated

2026-12-27 (Asia/Kolkata date)
