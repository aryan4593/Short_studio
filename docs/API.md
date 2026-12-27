# API Reference

The Express service defaults to `http://localhost:4000`. All API responses are JSON. Private project/job routes require an authenticated Clerk session when `AUTH_MODE=clerk`; local development mode uses the explicit `local_dev_user` identity.

## Authentication and shared behavior

- With Clerk enabled, the browser sends a Clerk session JWT as `Authorization: Bearer <token>`. The API verifies it through Clerk middleware.
- In local development mode, project/job routes use a single local identity and do not require a token. Production refuses to start unless Clerk mode and both Clerk keys are configured.
- Every project list/read and generation-job read is scoped to the authenticated user. The API creates the user row on first project submission.
- Helmet, configured CORS, and a limit of 120 requests/minute/client are applied. The JSON body limit is 1 MB.
- Standard error shape: `{ "error": { "code": "...", "message": "..." } }`. Validation errors may include an `issues` array of field paths/messages.

## Health endpoints

### `GET /api/health`

Public liveness endpoint; returns `200` while the API process responds.

```json
{ "status": "ok", "service": "shorts-api", "timestamp": "2026-11-02T06:00:00.000Z" }
```

### `GET /api/health/ready`

Checks PostgreSQL and Redis. Returns `200` with `status: "ready"` when both respond, otherwise `503` with `status: "not_ready"` and the unavailable dependency names.

## Project endpoints

### `GET /api/projects`

Returns projects owned by the current user, ordered by most recently updated. Each project includes its latest generation job summary.

Example response:

```json
{
  "projects": [
    {
      "id": "cl...",
      "title": "Space facts",
      "prompt": "A short topic prompt",
      "status": "DRAFT",
      "createdAt": "2026-11-02T06:00:00.000Z",
      "updatedAt": "2026-11-02T06:00:00.000Z",
      "generationJobs": [
        { "id": "cl...", "status": "COMPLETED", "currentStage": "completed", "progress": 100 }
      ]
    }
  ]
}
```

### `POST /api/projects/generate`

Send a UUID in `Idempotency-Key`. The signed-in owner gets a queued job with HTTP 202. Retrying the same submission returns that job with HTTP 200. Use a new key to draw a fresh idea.

- Send `{"random":true}` for a surprise, or `{"random":true,"preferences":"A cozy sci-fi mystery for teens"}` to guide the AI. Preferences accept up to 2,000 characters and respect the configured prompt limit.
- Alternatively, supply a specific `prompt` of at least eight characters or an existing `scriptId`. These three modes are mutually exclusive.
- New projects accept `duration` (30, 45 or 60 seconds), `tone` and `reviewFirst`. Review stops after the script. Videos include captions by default.

The `topic-selection` stage asks the configured language model for three topic and prompt pairs. The worker selects one at random and saves it on the project before starting the script. The selected prompt becomes the script’s `originalPrompt`. Poll `GET /api/generation-jobs/:jobId` for progress. Nothing is published.

### `POST /api/projects`

Creates a user-owned project and persists a generation-job row before submitting to BullMQ. Returns promptly with `202 Accepted`; it never waits for the worker.

Required header:

- `Idempotency-Key`: UUID. Repeating the same key and same payload returns the original project/job; reusing it with a different payload returns `409 IDEMPOTENCY_CONFLICT`.

Request body:

```json
{
  "title": "Space facts",
  "prompt": "Create a short about surprising facts in space."
}
```

`title` is optional (2–100 characters when supplied). `prompt` is required, trimmed, at least 8 characters, and limited by `MAX_PROJECT_PROMPT_LENGTH` (default 2,000). Unknown request fields are rejected. If title is omitted, the API derives a short title from the prompt.

Success response contains `{ "reused", "project", "job" }`. `job.status` begins as `QUEUED`. The processor performs an infrastructure check only: it checks the persisted project, then saves job progress/result. **It does not call an AI service or create script/video content.**

Possible errors: `400` for body/header validation, `401` when Clerk is enabled and the session is missing/invalid, `409` for an idempotency conflict, and `503 QUEUE_UNAVAILABLE` if Redis enqueue fails after the project/job rows have been saved. A queue submission failure is persisted as `FAILED`.

## Generation job endpoint

### `GET /api/generation-jobs/:jobId`

Returns job status only when the job belongs to the current user. Unknown IDs and IDs owned by someone else both return `404 JOB_NOT_FOUND`.

Example response:

```json
{
  "job": {
    "id": "cl...",
    "status": "ACTIVE",
    "currentStage": "infrastructure-check",
    "progress": 50,
    "attempts": 1,
    "errorCode": null,
    "errorMessage": null,
    "result": null,
    "project": { "id": "cl...", "title": "Space facts" }
  }
}
```

Job statuses are `QUEUED`, `ACTIVE`, `COMPLETED`, `FAILED`, and `CANCELLED`. BullMQ retries with exponential backoff; each status/result is persisted in PostgreSQL.

## Script generation API

All script routes require `requireUser` authentication and scope reads/writes to the authenticated owner. With local `AUTH_MODE=development`, the owner is the documented `local_dev_user`. All responses are JSON. The generation endpoint returns immediately; the existing generation-job endpoint supplies status.

### `POST /api/scripts/generate`

Headers: `Idempotency-Key: <UUID>`. A repeated key and identical request reuses its job; a different request with the same key returns `409`.

Request body (strict; unknown keys are rejected):

```json
{
  "projectId": "project-id",
  "topic": "Create a 45-second short about five surprising black hole facts.",
  "config": {
    "targetDuration": 45,
    "language": "English",
    "category": "Science",
    "targetAudience": "Curious general audience",
    "tone": "Educational",
    "style": "Facts",
    "sceneCount": 6,
    "includeCallToAction": true,
    "callToActionPreference": "Follow for more space facts"
  }
}
```

`targetDuration` is 30, 45, or 60. Tone is `Educational`, `Entertaining`, `Documentary`, `Storytelling`, or `Motivational`. Style is `Faceless documentary`, `Facts`, `Explainer`, or `Story-based`. Scene count is 2–12. Topic length is 8–2,000 characters. The project must belong to the caller. Returns `202` and `{ "job": { "id", "status", "currentStage", "progress" } }`. No provider call occurs inside the HTTP request.

### `GET /api/scripts/:id`

Returns `{ "script": ... }` for a script owned by the caller, including original prompt, configuration, provider/model metadata, approval state, project summary, and scenes ordered by `sceneNumber`. Foreign/missing scripts return `404 SCRIPT_NOT_FOUND`.

### `GET /api/scripts/project/:projectId`

Returns `{ "scripts": [...] }` for an owned project, newest drafts first. Foreign/missing projects return `404 PROJECT_NOT_FOUND`.

### `PATCH /api/scripts/:id`

Accepts any subset of generated script fields (`title`, `hook`, `totalDuration`, `language`, `narration`, `scenes`, `callToAction`, `description`, `hashtags`). Zod validates the payload, then deterministic checks enforce requested duration, scene totals, WPM-based narration range, and CTA requirements. Scene updates are stored transactionally. Only drafts can be edited; approved scripts return `409 SCRIPT_LOCKED`.

### `POST /api/scripts/:id/regenerate`

Requires a new `Idempotency-Key` UUID. Creates a new generation job using the stored original prompt and configuration; previous script versions remain available in project history. Returns `202` with the job summary.

### `POST /api/scripts/:id/approve`

Saves no request body. Marks the caller-owned draft approved and makes it read-only. Repeated approval is idempotent.

## Visual composition API (Phase 3A / 3A.1)

Visual planning is available only for approved scripts. All routes below are mounted under `/api/scripts/:scriptId/visual-compositions`, require the same authenticated owner as the script, and use asynchronous BullMQ processing for generation. Composition JSON is validated against the registered strict schema before it is stored or accepted from an edit.

New planner output uses composition schema `1.1`. Template-owned visible content and layout are compiled from `templateConfig`; `elements` contains supplemental visuals. Schema 1.0 records remain readable and editable. Schema 1.1 checks element bounds, approximate text-fit risk, animation timing, camera paths, required template elements, and explicit asset state. Overlap is permitted for layered compositions.

### `GET /api/scripts/:scriptId/visual-compositions/templates`

Returns registered template categories/templates and the available visual styles. Template validation schemas are not returned. Ownership of the script is checked.

### `POST /api/scripts/:scriptId/visual-compositions/generate`

Requires `Idempotency-Key: <UUID>`. Body: `{ "visualStyleId": "colorful-educational" }` (defaults to that style). Returns `202` with a visual planning job summary. A matching active request is reused; the API creates per-scene composition placeholders and never waits for the LLM.

### `GET /api/scripts/:scriptId/visual-compositions`

Returns scene-ordered composition records, including per-scene status, generation error, and composition JSON when ready.

### `GET /api/scripts/:scriptId/visual-compositions/scenes/:sceneId`

Returns one composition record only if the script and scene belong to the caller.

### `POST /api/scripts/:scriptId/visual-compositions/scenes/:sceneId/regenerate`

Requires a new `Idempotency-Key` UUID. Queues only the requested owned scene, retaining its existing visual style/continuity when available. Sibling composition rows are not changed.

### `POST /api/scripts/:scriptId/visual-compositions/scenes/:sceneId/validate`

Validates the request body against the versioned composition schema and verifies its scene ID and duration match the approved script scene. Returns `{ "valid": true, "composition": ... }` or `400 INVALID_COMPOSITION` with validation issues.

### `PATCH /api/scripts/:scriptId/visual-compositions/scenes/:sceneId`

Updates one existing composition after the same schema/scene checks. Unknown keys, unregistered templates/styles, unsupported element/animation types, missing template-owned elements, bounds/timing problems, and invalid template configuration are rejected. Schema 1.1 assets distinguish unresolved requests, external provider IDs, and stored asset IDs; legacy 1.0 asset IDs remain opaque. This edits structured data only; no animation code is executed and no media is fetched.

## Media, voiceover & subtitle API (Phase 3B)

All routes below are mounted under `/api/scripts/:scriptId/media`, require `requireUser`, and scope reads/writes to the authenticated script owner.

### `POST /api/scripts/:scriptId/media/prepare`

Requires `Idempotency-Key: <UUID>` and an `APPROVED` script. Body: `{ "generateImages": true, "generateAudio": true, "generateSubtitles": true, "voice": "...", "force": false, "targetSceneId": "..." }` (all fields optional; defaults to generating all three). Returns `202` with a `media-prepare` job summary (`200` if idempotently reused).

### `GET /api/scripts/:scriptId/media`

Returns `{ "assets": [...], "summary": { "total", "images", "audio", "subtitles" } }` for the owned script.

### `GET /api/scripts/:scriptId/media/assets/:assetId/content`

Streams the stored asset bytes (`image/*`, `audio/wav`, or `text/vtt`) for an owned asset, with `X-Content-Type-Options: nosniff`. For `SUBTITLE` assets, pass `?format=srt` to download the SubRip `.srt` track.

## Video rendering API (Phase 4)

All routes below are mounted under `/api/scripts/:scriptId/videos`, require `requireUser`, and scope operations to the authenticated script owner.

### `POST /api/scripts/:scriptId/videos/render`

Requires `Idempotency-Key: <UUID>` and an `APPROVED` script. Body: `{ "width": 1080, "height": 1920, "fps": 30, "burnSubtitles": true, "includeAudio": true, "preset": "veryfast", "crf": 23 }` (all optional). Creates a `Video` record and enqueues `video.render`, returning `202` (`200` if idempotently reused).

### `GET /api/scripts/:scriptId/videos`

Returns `{ "videos": [...] }` for the owned script ordered newest-first.

### `GET /api/scripts/:scriptId/videos/:videoId/content`

Streams the completed MP4 (`video/mp4`) with `Accept-Ranges: bytes` (`206 Partial Content` for byte-range requests) and `X-Content-Type-Options: nosniff`.

## Script generation behavior

The worker invokes the explicitly configured provider or labeled test-only mock. An ordered provider fallback chain is used only when explicitly configured. Script and visual planning responses use the provider-independent LLM contract, structured JSON output where supported, and local Zod validation. Script generation allows one correction request; visual planning uses bounded correction attempts and advances through a configured provider chain when a response fails validation. Provider/network errors follow bounded retry policies. Generated scripts are not independently researched or fact-checked.
