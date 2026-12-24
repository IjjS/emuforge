Issue-Id: 863
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|main-run-51469389126|bug
Issue-Check-Ids: studio.cloudfront-request-alias, studio.dynamodb-delete-a-table
Issue-Commit: 28878a33ed6d90eadd7288f0159c1eb172b28d0a

# The run of main after the CloudFront merge fails two origin unit tests and two Studio integration checks

> Identified against commit `28878a33ed6d90eadd7288f0159c1eb172b28d0a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push that carried the merge of issue 125 (CloudFront) failed in two steps.

Step `studio-unit`: 2 of 16,491 tests failed, both in
`studio/src/providers/aws/area/services/cloudfront/editor/origins/origins.test.tsx` (line 715): "checks the Add and
submit boundaries with 100 origins" and "... with 101 origins". Each timed out at the test's 30,000 ms (they ran
47.6 s and 55.7 s on the runner). The file took 137 s there. The other 1,010 files passed.

Step `integration`: two Studio checks failed.

- `studio.cloudfront-request-alias`: the check expects the refusal of `AssociateAlias` to be read as
  `kind: "not-implemented"`; the run got `kind: "other"`. The emulator answered the PUT with 400 where the check's
  scenario was written against a 501.
- `studio.dynamodb-delete-a-table`: 2 of 3 criteria lines failed; the table's state was expected to read
  "Deleting" and the screen held `["not read yet", null]`.

A third failed check of the same step is an engine check and is filed apart (issue 864).

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/51469389126 (push `28878a33`, the merge of issue 125, made behind `main` by 245 paths; every service
  selected; conclusion `failure`). The failed steps' log is kept on the PM's machine at `.pm/run/ci-28878a33e.log`.
- The run built emulator 1.0.1374. The whole check of `feat/125` passed on emulator 1.0.1367
  (`2bd5f804`, record `output/checks/2026-12-24T090021.json` of its worktree), and the run before this one
  (https://github.com/IjjS/emuforge/actions/runs/51362353356, push `d0521a71`) passed with every service selected.
- `studio-unit` summary: `Test Files 1 failed | 1010 passed (1011)`, `Tests 2 failed | 16489 passed (16491)`,
  `Error: Test timed out in 30000ms.`
- `integration` summary: request checks 794 passed of 795; relay fidelity 25/25.
- `studio.cloudfront-request-alias`: `studio request: PUT .../associate-alias -> 400`, then
  `expect(received).toMatchObject(expected)`: expected `"kind": "not-implemented"`, received `"kind": "other"`,
  `"operation": "AssociateAlias"`.
- `studio.dynamodb-delete-a-table`: `Expected value: "Deleting"`, `Received array: ["not read yet", null]`, twice.

## Steps to Reproduce

1. Refresh the machine's emulator image to 1.0.1374 or later (`pm-emulator-image refresh`, the PM's).
2. Run the two integration checks by their IDs on `main` at `28878a33` or later.
3. Run `origins.test.tsx` under a load like the runner's (the whole `studio-unit` step); alone on a fast machine
   the two cases finish inside their bound.

## Expected

- The two origin boundary cases finish well inside their bound on the hosted runner, with what they assert kept.
- Find first what emulator 1.0.1374 answers to `AssociateAlias` and to the read of a table being deleted, against
  what 1.0.1367 answered. Studio shows what the emulator answers; a confirmed check changes only on the PM's
  recorded decision.
- The run of `main` passes.

## Out of scope

- `engine.compose-databases-answer-on-described-host-ports` (issue 864).
- The bounds of the workflow's steps (issue 849).
