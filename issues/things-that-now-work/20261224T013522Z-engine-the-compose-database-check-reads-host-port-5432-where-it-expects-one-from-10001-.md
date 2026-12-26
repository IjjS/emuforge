Issue-Id: 864
Issue-Severity: MEDIUM
Issue-Module: engine
Issue-Kind: bug
Issue-Source: finder
Issue-Key: engine|compose-database-host-ports|bug
Issue-Check-Ids: engine.compose-databases-answer-on-described-host-ports
Issue-Commit: 28878a33ed6d90eadd7288f0159c1eb172b28d0a

# The Compose database check reads host port 5432 where it expects one from 10001 on the run of main

> Identified against commit `28878a33ed6d90eadd7288f0159c1eb172b28d0a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

In the run of the workflow `main` for push `28878a33`, the check
`engine.compose-databases-answer-on-described-host-ports` failed after 13.3 s: it expected a published host port
of 10001 or higher and read 5432. The three other checks of the Compose database range passed in the same run
(`engine.product-database-range-refuses-private-api`, `engine.compose-database-range-refuses-occupied-ports`,
`engine.compose-check-forms-omit-database-publications`). The merge the push carried (issue 125) changed no path
of the Compose form, and the check passed in the run before it on emulator 1.0.1367 or earlier; this run built
emulator 1.0.1374.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/51469389126 (push `28878a33`, the merge of issue 125, made behind `main` by 245 paths; every service
  selected; conclusion `failure`). The failed steps' log is kept on the PM's machine at `.pm/run/ci-28878a33e.log`.
- The run built emulator 1.0.1374. The whole check of `feat/125` passed on emulator 1.0.1367
  (`2bd5f804`, record `output/checks/2026-12-24T090021.json` of its worktree), and the run before this one
  (https://github.com/IjjS/emuforge/actions/runs/51362353356, push `d0521a71`) passed with every service selected.
- The check's log ends: `verdict failed Error: expect(received).toBeGreaterThanOrEqual(expected)`,
  `Expected: >= 10001`, `Received: 5432`.

## Steps to Reproduce

1. Refresh the machine's emulator image to 1.0.1374 or later (`pm-emulator-image refresh`, the PM's).
2. Run the check by its ID on `main` at `28878a33` or later.

## Expected

Find first whether emulator 1.0.1374 describes or publishes its database ports otherwise than 1.0.1367 did. The
databases of the Compose form answer on the host ports the product describes, and the check passes.

## Out of scope

- The Studio failures of the same run (issue 863).
