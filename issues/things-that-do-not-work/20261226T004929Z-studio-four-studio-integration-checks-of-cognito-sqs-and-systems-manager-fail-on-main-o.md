Issue-Id: 866
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|main-check-emulator-1.0.1393|bug
Issue-Check-Ids: studio.cognito-request-update-a-user-pool, studio.sqs-read-fifo-queue-shows-groups, studio.ssm-request-put-parameter-as-the-create-form-sends, studio.ssm-request-put-parameter-as-the-edit-form-sends
Issue-Commit: b9aae09a3b05db070dc455bb8af918039a850a43

# Four Studio integration checks of Cognito, SQS and Systems Manager fail on main on emulator 1.0.1393

> Identified against commit `b9aae09a3b05db070dc455bb8af918039a850a43`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The whole check of `main` at `b9aae09a`, run by the pm after the machine's emulator image moved from 1.0.1367 to
1.0.1393, failed its integration step with six checks. Two are already open (issue 863,
`studio.cloudfront-request-alias`; issue 864, `engine.compose-databases-answer-on-described-host-ports`). The other
four passed on 1.0.1367 in the whole checks of issues 537 and 125 and are filed here:

- `studio.cognito-request-update-a-user-pool`: the request Studio sends for `UpdateUserPool` is answered 400 and
  read as `UpdateUserPool failed: other`; a direct `UpdateUserPool` of the check answers 200 right after.
- `studio.sqs-read-fifo-queue-shows-groups`: 1 of 2 criteria lines failed. "Read messages" should show all three
  messages with their group and, in the detail, the group and deduplication id; the emulator reports 3 available
  and the screen showed none within 10 s ("a deduplication id is shown": expected > 0, received 0).
- `studio.ssm-request-put-parameter-as-the-create-form-sends` and
  `studio.ssm-request-put-parameter-as-the-edit-form-sends`: the policy the emulator reports holds
  `"Timestamp": "2035-01-01T00:00:00Z"` where the check expects `"2035-01-01T00:00:00.000Z"`.

## Evidence

- `pm-check .` on `main`, 2026-12-26: `NOT PASSED commit=b9aae09a3 scope=main failed=['integration']`, emulator
  1.0.1393 (`bb47e478a3db35ddc539aed186e5da4ab56499e8`); 795 request and 358 browser checks selected; every other
  step passed (studio-unit 668.6 s).
- Logs kept on the PM's machine: `.pm/run/evidence/main-1.0.1393-check-integration-20261226.log` and, per check,
  `.pm/run/evidence/main-1.0.1393-<check>.log`.
- Cognito: `studio request: POST / -> 400`, `direct UpdateUserPool: status 200`,
  `verdict failed RequestError: UpdateUserPool failed: other.`
- SQS: `Timeout 10000ms exceeded while waiting on the predicate`, `Expected: > 0`, `Received: 0`.
- Systems Manager: `- "Timestamp": "2035-01-01T00:00:00.000Z"` / `+ "Timestamp": "2035-01-01T00:00:00Z"`.
- The run of `main` on GitHub Actions on 1.0.1374 (51469389126) did not fail these four.

## Steps to Reproduce

1. With the machine's emulator image at 1.0.1393 or later, run the four checks by their IDs on `main`.

## Expected

For each check, find first what the emulator answers now against what it answered on 1.0.1367. Studio shows what
the emulator answers; a fault of a screen or of the request Studio sends is fixed there, and a confirmed check
changes only on the PM's recorded decision. The four checks pass.

## Out of scope

- The two failures of the same check that issues 863 and 864 hold.
