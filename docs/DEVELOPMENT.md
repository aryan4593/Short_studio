# Development Guide

## Requirements

- Node.js 22.12 or newer and npm 10.8 or newer.
- Docker Compose v2 for local PostgreSQL and Redis.
- A Gemini API key by default, or credentials for GroqCloud/OpenRouter when selected. Ollama is only needed when explicitly selected and is not required to build or run automated tests.
- JavaScript ES modules (`.js`) for backend/workers/packages and `.jsx` for React. TypeScript is not used; Prisma schema and migrations remain native formats.

## First-time setup with a fresh database

From the repository root:

```bash
cp .env.example .env
docker compose up -d --wait
npm install
npm run db:generate
npm run db:format
npm run db:migrate
npm run dev
```

Open <http://localhost:5173/dashboard>, create a project, choose **Generate script**, and submit a topic. The API returns a job ID immediately; the worker calls the configured LLM and opens the editor when complete.

## Upgrade an existing Phase 1 database

The Phase 1 repository did not include migration history. Do not run `migrate dev` against an existing database until it has been baselined; Prisma may otherwise ask to reset the database.

1. Confirm the database already contains the Phase 1 tables matching `packages/database/prisma/migrations/20261102000000_phase1_baseline/migration.sql` and has no existing Prisma migration history.
2. Add the LLM settings below to your existing `.env`; do not overwrite existing credentials/settings by copying `.env.example` over it.
3. Mark the existing Phase 1 schema as the baseline and deploy the additive Phase 2 and Phase 3A migrations:

```bash
npm run db:generate
npm run db:baseline:phase1
npm run db:deploy
```

`db:baseline:phase1` records the baseline as applied without executing its SQL. Use it only when those Phase 1 tables already exist and match the baseline. For a fresh database, use `npm run db:migrate` instead.

## LLM provider configuration

The worker reads provider settings from the root `.env`. Provider failover is disabled unless `LLM_FALLBACK_PROVIDER` explicitly enables it.

## Storyboard visuals

New videos default to **Storyboard**. The worker makes one structured planning request per media job. It can use one or two stock shots for a real-world scene or a Canvas animation for an explanatory or illustrative scene. Storyboard providers use focused queries and require specified landmark or subject terms in source metadata. When a primary stock shot is unavailable, the worker makes a local Canvas illustration for that scene and identifies it in the result. An explicit **Replace a scene visual** search keeps the current visual if the new search fails and keeps the existing voiceover and captions.

Set `MEDIA_PROVIDER=pixabay` with `PIXABAY_API_KEY` for footage and photos, or `MEDIA_PROVIDER=openverse` for keyless images with Wikimedia Commons fallback. Pexels also supports footage when configured. The editor displays the available source and license information. Review each shot’s relevance and license before publishing.

Metadata ranking runs by default. To also compare available stock thumbnails locally, install the optional `@huggingface/transformers` package in the worker environment and point `STOCK_CLIP_MODEL_DIRECTORY` at an absolute directory containing a Transformers.js CLIP model, tokenizer and processor files, and quantized ONNX weights. For example, use the files for `Xenova/clip-vit-base-patch32`. CLIP runs on CPU and scores up to three shortlisted candidates. The worker falls back to metadata ranking when the local model or thumbnails are unavailable.

### GroqCloud primary with Groq and Gemini failover

```dotenv
LLM_PROVIDER=groq
LLM_FALLBACK_PROVIDER=gemini
GROQ_API_KEY=your-first-server-side-key
GROQ_API_KEY_2=your-second-server-side-key
GROQ_MODEL=your-enabled-model-id
GROQ_MODEL_2=optional-different-model-id
GEMINI_API_KEY=your-server-side-fallback-key
GEMINI_MODEL=gemini-3.8-flash
GEMINI_THINKING_LEVEL=low
LLM_MAX_RETRIES=0
LLM_TIMEOUT_MS=60000
LLM_MIN_REQUEST_INTERVAL_MS=2000
```

Requests try Groq key 1, then Groq key 2, then Gemini. Each new generation alternates which Groq key is tried first. `GROQ_MODEL_2` can select a separate model for the second key; if blank, it uses `GROQ_MODEL`. The example sets `LLM_MAX_RETRIES=0`, so a failed key/provider advances without internal retries, and spaces outbound LLM requests by two seconds. Adjust `LLM_MIN_REQUEST_INTERVAL_MS` to match the selected model's rate limits. Worker success logs report the route label (for example, `groq-key-2`) without logging credentials. Multiple keys in one Groq organization/project do not multiply its rate limits; they mainly cover credential-specific failures. Keep all keys only in the server-side root `.env`; never add them to a `VITE_` variable or browser code. Check provider pricing, quotas, and data terms before use.

### Gemini as primary (optional)

```dotenv
LLM_PROVIDER=gemini
GEMINI_API_KEY=your-server-side-key
GEMINI_MODEL=gemini-3.8-flash
GEMINI_THINKING_LEVEL=low
```

### OpenRouter

```dotenv
LLM_PROVIDER=openrouter
OPENROUTER_API_KEY=your-server-side-key
OPENROUTER_MODEL=provider/model-id
```

Both use OpenAI-compatible chat completions and provider model-list health checks. Keep keys server-side and check each service's pricing, quotas, and data terms.

### Ollama (optional local provider)

Set the model explicitly in `.env` (the example is configurable):

```dotenv
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:7b
LLM_TIMEOUT_MS=120000
SCRIPT_WORDS_PER_MINUTE=145
```

Install/start Ollama and pull the configured model, for example:

```bash
ollama pull qwen2.5:7b
```

If you choose a different model, change `OLLAMA_MODEL` and pull that model. The API and worker must be able to reach `OLLAMA_BASE_URL`.

Provider calls time out after `LLM_TIMEOUT_MS`. Transient HTTP 429/5xx, timeout, and connection failures retry up to `LLM_MAX_RETRIES` times with exponential backoff beginning at `LLM_RETRY_BASE_DELAY_MS`; the default schedule is 1, 2, then 4 seconds. A provider `Retry-After` cooldown and `LLM_MIN_REQUEST_INTERVAL_MS` can make a retry wait longer. Daily quota exhaustion and non-transient HTTP errors do not use these retries. Once the configured provider chain is exhausted, the job is marked failed instead of immediately repeating the full chain through BullMQ. HTTP 401/403 fail immediately at each provider and advance to the next configured provider. Gemini 3 defaults to low thinking for shorter response times; set `GEMINI_THINKING_LEVEL` to `medium` or `high` when quality needs more reasoning.

### Mock provider (tests only)

Set `LLM_PROVIDER=mock` only for local pipeline demonstrations. Output is explicitly labeled as test data and does not claim to contain researched facts. Automated tests inject this provider without requiring GPU/model downloads or API credits.

## API and worker flow

- `POST /api/scripts/generate` persists a `GenerationJob`, queues it, and returns `202` with a job ID.
- The JavaScript worker deterministically optimizes the validated request into a creative brief and scene arc, then invokes the configured adapter once per generation attempt. This adds no extra provider call or API cost. It validates structured output and word timing, allows one correction pass for invalid output, and saves the script/scenes.
- The frontend polls `GET /api/generation-jobs/:jobId`, then opens the editor.
- `GET /api/scripts/:id`, `GET /api/scripts/project/:projectId`, `PATCH /api/scripts/:id`, `POST /api/scripts/:id/regenerate`, and `POST /api/scripts/:id/approve` are all owner-scoped.
- Scripts are generated from the model's knowledge; Phase 2 does not perform web research or fact verification. Review claims before publishing.

## Visual planning (Phase 3A)

Approve a script in the editor, then use **Plan visuals** to select one of the registered visual styles and queue a plan for every scene. The worker considers the full script and neighboring scene context, uses the explicitly configured LLM, validates all compositions, and stores one versioned JSON composition per scene. The editor shows each template, why it fits the scene, visual elements, and animation instructions. Use **Regenerate scene** to replace one scene's composition while retaining established visual continuity. Templates and styles are centrally registered in `packages/ai-core/src/visual/registries.js`; adding a category does not require planner code changes.

This phase defines compositions only. It does not download assets, generate images/video, render animations, produce voice/subtitles, or publish videos. The LLM is instructed to return only supported JSON; the application rejects arbitrary executable code and unsupported fields.

## Tests and checks

```bash
npm test
npm run test:integration
npm run build
npm run lint
npm run format:check
```

`npm test` runs deterministic provider, script and visual schema/planner, ownership, API-service, and worker persistence unit tests. All provider responses in tests are mocked; tests do not consume API credits. `npm run test:integration` requires the migrated PostgreSQL and Redis services to be running. It uses an isolated queue, a temporary local project, and the test-only mock provider; test data is cleaned up afterward.

The Phase 1 infrastructure smoke flow remains available with `npm run smoke`.

## Useful database and service commands

```bash
docker compose ps
docker compose logs -f postgres redis
npm run db:studio
npm run db:format
npm run db:deploy
docker compose down
```

`docker compose down -v` deletes local PostgreSQL and Redis data volumes. Do not run it if you need to preserve local data.
