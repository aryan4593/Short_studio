# Database

The repository defines the PostgreSQL schema in `packages/database/prisma/schema.prisma`. The generated Prisma JavaScript client is created in `node_modules` by `npm run db:generate`; generated dependencies are not committed.

## Models

- **User:** Clerk user ID is the primary key; optional unique email. Owns projects, generation jobs, YouTube accounts, and publishing jobs.
- **Project:** owner, prompt, title, lifecycle status, timestamps. Owns jobs, assets, and rendered video records.
- **GenerationJob:** owner and project, JSON input/result, status, current stage/progress, error details, attempt count, required idempotency key, timestamps. The compound user/idempotency unique index deduplicates project/job submissions per owner.
- **GeneratedScript:** user/project/job-owned script draft or approved script. Stores the original prompt, generation configuration JSON, title/hook/narration, duration, language, call to action, description, hashtags, provider/model, and timestamps. Each generation job can create at most one script; regeneration creates a new job and script version.
- **ScriptScene:** ordered scene narration, duration, visual description, mood, and transition. Scene numbers are unique within a script.
- **VisualComposition:** one composition row per script scene, associated to its user, project, script, and most recent generation job. Stores validated composition JSON, schema version, selected template, queue/generation/ready/failure status, and any generation error. A unique `scriptSceneId` keeps scene regeneration isolated to one scene.
- **AgentExecution:** one durable stage/agent execution record per generation job, with JSON input/output, status, errors, and timestamps.
- **GeneratedAsset:** owner/project/script/scene/job-scoped media metadata (`assetKey`, `type`, `status`, `provider`, `storageKey`, `mimeType`, `sizeBytes`, `metadata`, `errorMessage`, timestamps). Media bytes are stored via the asset storage adapter, not in PostgreSQL.
- **Video:** owner/project/script/job-scoped rendered output (`storageKey`, `mimeType`, `sizeBytes`, dimensions, duration, frame rate, status, error details, metadata, and timestamps).
- **YouTubeAccount:** owner, channel identity, scopes, expiry, and token fields named `accessTokenCiphertext` / `refreshTokenCiphertext` to make the storage requirement explicit. Encryption/decryption and key rotation are not implemented; never write plaintext tokens to these fields.
- **PublishingJob:** owner, video, connected account, title/description/tags, schedule, publishing status, external YouTube video ID, errors, and timestamps.

## Relationships

`User 1→many Project`, `User 1→many GenerationJob`, `Project 1→many GenerationJob`, `GenerationJob 1→many AgentExecution`, `GenerationJob 1→0..1 GeneratedScript`, `GeneratedScript 1→many ScriptScene`, `ScriptScene 1→0..1 VisualComposition`, and each visual composition belongs to one user, project, and generated script. `User 1→many GeneratedScript`, `Project 1→many GeneratedScript`, `Project 1→many GeneratedAsset`, `Project 1→many Video`, `User 1→many YouTubeAccount`, and `Video/YouTubeAccount/User 1→many PublishingJob` remain.

Project-owned work and dependent records cascade on deletion. User-owned projects/jobs/accounts/publishing jobs also cascade. Review retention and soft-delete requirements before adding production deletion flows.

## Indexes and constraints

The schema indexes owner/status/time access patterns, project history, job status recovery, stage execution lookup, project asset/video history, and generated-script history. Idempotency is unique per user; YouTube channel identity is unique per user. Emails are optional and unique when present. Add indexes only for observed query patterns. Project and job creation run in one PostgreSQL transaction before queue submission.

## Migrations

```bash
npm run db:generate
npm run db:migrate
npm run db:studio
```

The migration history includes the Phase 1 baseline, Phase 2 generated-script tables, and the additive Phase 3A `VisualComposition` table/status enum/indexes/foreign keys. Fresh databases run `npm run db:migrate`. For an existing Phase 1 database with schema present but no Prisma migration history, verify its tables match the Phase 1 baseline, run `npm run db:baseline:phase1` once, then `npm run db:deploy` to apply subsequent additive migrations without resetting data. Do not baseline an empty or drifted database. Use `prisma migrate deploy` for deployment workflows.

## TODO

- Decide whether `User` is synchronized through Clerk webhooks or created on first authenticated request.
- Define lifecycle transition constraints and retention/deletion semantics.
- Implement envelope encryption for OAuth tokens with a managed key, versioning, and rotation before YouTube OAuth is enabled.
- Decide artifact retention and object storage strategy before generated media is persisted.
