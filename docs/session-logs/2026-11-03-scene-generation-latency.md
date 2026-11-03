# Scene generation latency troubleshooting — 2026-11-03

## Findings

- Inspected live generation job `cmw0j1zej000dnbia2qk3ff5i`. It was retrying sequential all-scenes work and had only two of six scenes READY after six attempts.
- BullMQ history showed Groq rejecting a request for 8,141 tokens against the configured model's 8,000 TPM limit. The per-scene planner prompt redundantly included the full narration in addition to the selected scene and neighboring narration.
- The provider chain was advancing to the next provider after any successful call. When a Groq response needed schema correction, the correction call moved to Gemini. Gemini's free-tier daily request quota was exhausted, so repeated queue attempts could not complete the remaining scenes.
- The failed job remains failed with scenes 1 and 2 preserved. No new live provider request was made during this troubleshooting session.

## Changes

- Removed duplicated full-script narration from each per-scene request.
- Kept correction requests on the provider that returned a successful response; only request failures advance the provider chain.
- Classified Gemini free-tier daily request exhaustion as non-retryable by BullMQ.
- Persisted per-scene job progress and added safe scene start/completion timing and provider-route logs.
- Added regression tests for provider correction routing, daily quota handling, and prompt context.

## Verification

- `npm test` — passed (7 test files).
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `git diff --check` — passed.

## Next step

Start a new “Generate all scenes” request after the worker has reloaded the updated code. READY scenes are preserved/skipped. If the configured Groq provider still cannot return schema-valid compositions and Gemini's daily quota remains exhausted, generation will fail promptly with a clear provider error; the Gemini daily request quota must reset or be raised before that fallback can work.
