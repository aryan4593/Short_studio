# Scene regeneration validation follow-up — 2026-11-03

## Findings

- API liveness and readiness endpoints returned healthy; readiness confirmed PostgreSQL and Redis.
- Two recent visual regeneration jobs completed provider calls but failed local validation: one `selectionRationale` exceeded the 300-character composition limit, and another reused the adjacent scene's template without a rationale recognized by the planner.
- The errors were persisted on the scene/job records, but the failed state made the action look unresponsive in the editor.

## Changes

- The provider response schema accepts a longer temporary rationale, then planner normalization bounds it to the stored schema's 300-character maximum.
- Repeated adjacent templates receive a concise continuity explanation when the model omitted one; prompts now state the character limit and adjacent-template requirement.
- Added a regression test for long rationale normalization and repeated adjacent templates.

## Verification

- `npm test` — passed (7 test files).
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `git diff --check` — passed.
- API liveness and readiness checks — passed; database and Redis reported healthy.
- No live provider request was made.

## Next step

Submit a new “Generate all scenes” request to retry failed/missing scenes. Existing READY scenes remain and are skipped. The most recent failed requests are not automatically requeued.
