Issue-Id: 733
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-clients.cache|read-reported-from-disk-cache-once
Issue-Check-Ids:
Issue-Commit: 3d1cce429033b2dfe2a4926856a793183454ae2a

# Find why a ListBuckets of Studio's client was once reported as served from the browser's disk cache

> Identified against commit `3d1cce429033b2dfe2a4926856a793183454ae2a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

`studio.aws-clients-every-read-reaches-the-engine`, a safety check of no service (issue 26), failed once on this
machine: the browser's own record (Chrome DevTools Protocol `Network` events) reported the page's second
`ListBuckets` (`GET /` on the engine) as served from the disk cache. It passed in the two runs after. Studio's
clients send every `GET` and `HEAD` with `cache: 'no-store'` (`studio/src/lib/aws/client-factory.ts`), which should
keep the browser from answering one from its cache, so either a read can leave the factory without that mode, or the
engine's answer can be reused in a way the mode does not cover, or the check's record reads the browser's flags
wrongly. Which is not known. The check's property is that a read shows the emulator's current state.

## Evidence

- The whole check of `feat/679` at `8ec0312e` on emulator 1.0.828, 2026-11-30: the check failed with one engine
  answer from the browser's cache (`.pm/run/emulator-1.0.828-failures.md`, last row; the run's own log was in the
  worktree `emuforge-679`, removed since). Issue 679's focused run after it passed (`.pm/archive/679/report.md`).
- Nothing shows the emulator's change of version as the cause: a direct `ListBuckets` on 1.0.828 answers with the
  headers `content-type`, `x-amz-request-id`, `x-amz-id-2`, `content-length`, `date` and no `Cache-Control`, `ETag`,
  `Last-Modified` or `Expires` (`.pm/issue-721/probe/probe-1.log`, section 4).
- The check: `tests/integration/studio/aws-clients-cache.spec.ts`, line 3 ("no answer of the engine from the
  browser's cache"); the record: `tests/integration/studio/support/aws-clients.ts`, `CacheRecord`.

## Steps to Reproduce

1. `pm-check <worktree> --checks studio.aws-clients-every-read-reaches-the-engine`, several times, also while the
   machine is busy with another run.
2. In a failing run's log read the lines `browser record: GET / answered 200 from …`.

## Expected

- The cause of the one failure is found: whether a second read of Studio's clients can be answered without reaching
  the engine.
- If it can, Studio or the engine is fixed so that no read is; if the record misreads the browser, the check's record
  is corrected with the reason.
- `studio.aws-clients-every-read-reaches-the-engine` passes on every run.

## Out of scope

The other lines of the check, which held in every run.
