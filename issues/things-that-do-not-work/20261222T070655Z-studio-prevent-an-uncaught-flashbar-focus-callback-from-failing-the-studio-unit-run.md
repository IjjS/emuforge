Issue-Id: 826
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|unit-run|flashbar-focus-debounce-css-undefined
Issue-Check-Ids: studio-unit
Issue-Commit: 1ea23f976490cde03bfc7fe4647db9d4efe7cd31

# Prevent an uncaught Flashbar focus callback from failing the Studio unit run

> Identified against commit `1ea23f976490cde03bfc7fe4647db9d4efe7cd31`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Vitest reported an uncaught exception in a Cloudscape Flashbar focus callback during the Studio unit suite.
All selected tests passed, yet the process exited with code 1. Vitest attributed the event to the SQS queue
page test file. The precise triggering test and timing are unknown. The stack differs from the transition
callback in #823, whose fix was already included.

## Evidence

The #167 s4 fast check against f6e2ded9 failed at studio-unit. Archived in
`emuforge-167-s4/output/logs/s4-critique-r6-fast-1ea23f97/` as `last.json` and `check-studio-unit.log`.
The latter reports 243 files and 6,252 tests passed, one unhandled error and exit 1:

    ReferenceError: CSS is not defined
    Object.focusFlashById [as current] node_modules/src/flashbar/flash.tsx:103:76
    node_modules/src/internal/hooks/use-debounce-callback/index.ts:17:23
    Timeout._onTimeout node_modules/src/internal/debounce.ts:20:7

## Steps to Reproduce

1. In a Studio checkout of the identified commit, install dependencies with `bun install --frozen-lockfile`.
2. From studio, run `bun run test:unit src/providers/aws/area/services/sqs/pages/queue-page.test.tsx` through a reserved Vitest slot. No emulator is needed.
3. Inspect the unhandled errors and exit status. The observed run used the related selection in the archived record. An isolated run may not reproduce the timing.

## Expected

- The queue page tests and the Studio suite complete without an uncaught Flashbar focus callback.
- With all tests passing and no unhandled errors, the unit process exits successfully.
- Unrelated uncaught exceptions still fail the run.

## Out of scope

Changes to ElastiCache, SQS service behavior or the emulator.
