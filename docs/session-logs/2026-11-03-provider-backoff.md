# Provider retry backoff — 2026-11-03

## Changes

- Transient HTTP 429/5xx, request timeout, and connection failures now use three provider retries with exponential waits of 1s, 2s, and 4s by default.
- Existing `Retry-After` headers/provider cooldown messages and the configured minimum request interval can extend those waits.
- Permanent errors and explicit exhausted daily quotas are not retried.
- Updated worker defaults, root local `.env`, `.env.example`, safe worker startup logging, and development documentation.

## Verification

- Provider regression tests verify exact 1s/2s/4s delays, retry-after behavior, daily quota no-retry behavior, and timeout bounds.
- `npm test` — passed (7 test files).
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `git diff --check` — passed.
- Effective worker settings read safely: three provider retries, 1,000ms base delay, 2,000ms minimum request interval, concurrency one.
- No live provider call was made.
