# Database

Phase 1 defines the PostgreSQL schema in `packages/database/prisma/schema.prisma`. The generated Prisma JavaScript client is created in `node_modules` by `npm run db:generate`; generated dependencies are not committed.

## Models

- **User:** Clerk user ID is the primary key; optional unique email. Owns projects, generation jobs, YouTube accounts, and publishing jobs.
- **Project:** owner, prompt, title, lifecycle status, timestamps. Owns jobs, assets, and rendered video records.
- **GenerationJob:** owner and project, JSON input/result, status, current stage/progress, error details, attempt count, required idempotency key, timestamps. The compound user/idempotency unique index deduplicates project/job submissions per owner.
- **AgentExecution:** one durable stage/agent execution record per generation job, with JSON input/output, status, errors, and timestamps.
- **GeneratedAsset:** project-owned media metadata, type, provider label, storage key, MIME type, size, metadata, and creation time. Media bytes are not stored in PostgreSQL.
- **Video:** project-owned output storage key, dimensions, duration, frame rate, status, metadata, and timestamps.
- **YouTubeAccount:** owner, channel identity, scopes, expiry, and token fields named `accessTokenCiphertext` / `refreshTokenCiphertext` to make the storage requirement explicit. Encryption/decryption and key rotation are not implemented; never write plaintext tokens to these fields.
- **PublishingJob:** owner, video, connected account, title/description/tags, schedule, publishing status, external YouTube video ID, errors, and timestamps.

## Relationships

`User 1→many Project`, `User 1→many GenerationJob`, `Project 1→many GenerationJob`, `GenerationJob 1→many AgentExecution`, `Project 1→many GeneratedAsset`, `Project 1→many Video`, `User 1→many YouTubeAccount`, and `Video/YouTubeAccount/User 1→many PublishingJob`.

Project-owned work and dependent records cascade on deletion. User-owned projects/jobs/accounts/publishing jobs also cascade. Review retention and soft-delete requirements before adding production deletion flows.

## Indexes and constraints

The schema indexes owner/status/time access patterns, project history, job status recovery, stage execution lookup, and project asset/video history. Idempotency is unique per user; YouTube channel identity is unique per user. Emails are optional and unique when present. Add indexes only for observed query patterns. Project and job creation run in one PostgreSQL transaction before queue submission.

## Migrations

```bash
npm run db:generate
npm run db:migrate
npm run db:studio
```

The initial schema is ready to create via Prisma Migrate. No committed migration SQL exists yet; the first `db:migrate` command creates the local initial migration. Review and commit migration files before sharing schema changes with other environments. Use `prisma migrate deploy` in deployment workflows, not `migrate dev`.

## TODO

- Decide whether `User` is synchronized through Clerk webhooks or created on first authenticated request.
- Define lifecycle transition constraints and retention/deletion semantics.
- Implement envelope encryption for OAuth tokens with a managed key, versioning, and rotation before YouTube OAuth is enabled.
- Decide artifact retention and object storage strategy before generated media is persisted.
