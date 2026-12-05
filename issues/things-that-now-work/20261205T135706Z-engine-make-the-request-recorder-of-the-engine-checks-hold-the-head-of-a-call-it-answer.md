Issue-Id: 790
Issue-Severity: MEDIUM
Issue-Module: engine
Issue-Kind: bug
Issue-Source: finder
Issue-Key: engine|integration.request-recorder|records-no-head
Issue-Check-Ids: engine.relay-no-secret-in-output,engine.relay-stays-on-loopback,engine.relay-s3-signed-chunk-above-cap-ends-cleanly,engine.relay-early-answer-matches-direct
Issue-Commit: a388ad74a31387f18065e38d788f8969e321716c

# Make the request recorder of the engine checks hold the head of a call it answered

> Identified against commit `a388ad74a31387f18065e38d788f8969e321716c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the push of `main` at `74b885de` (issue 610, a merge made behind `main` by 65 paths) failed at its
integration step on one engine check: `engine.relay-no-secret-in-output` ended `error` with
`PutObject with canaries: the request recorder recorded no head`. Issue 610 changes only Studio's ECS screens and
their checks; no engine path and no path of `tests/integration/engine/` is in it or in the 65 paths `main` gained
(issue 771, Studio and its checks). The same check passed in the runs of the pushes before it (`65de3312`,
run 47518726037) and in every whole check of the day.

The message comes from `tests/integration/engine/support/recorder.rs` (`record`): the check sends a call to the
recorder, the send returns an answer, and the head the recorder's thread should have stored for that call is not in
the list when the check reads it right after. The check then cannot run, which is the verdict `error`. The cause is
not found; a reading of the code suggests the recorder's thread answers the call before it stores the head, so a
check on a slow or loaded runner reads the list between the two. That is a reading, not shown by a run.

With no second run, a check that sometimes cannot run fails the run of a push and the whole check of an issue.

## Evidence

- https://github.com/IjjS/emuforge/actions/runs/47524555349 (push `74b885de`), step `integration`, services selected: `ecs`.
- `.pm/run/ci-74b885ded.log`: `test relay_no_secret_in_output ... FAILED`,
  `assertion failed at tests/../support/check.rs:234:9: engine.relay-no-secret-in-output: error: PutObject with canaries: the request recorder recorded no head`;
  the other three checks of `relay_safety.rs` passed in the same run.
- `tests/integration/engine/support/recorder.rs`, `record` (the line that raises the message).

## Steps to Reproduce

Not reproduced on demand. Run the engine's integration checks (`relay_safety`) repeatedly on a loaded machine and
read the verdict of `engine.relay-no-secret-in-output`.

## Expected

A call the recorder answered has its head in the recorder's list when `record` reads it, every time, whatever the
machine's load: the order of "store the head" and "answer" (or how `record` waits for the head) does not rest on
time. No retry and no sleep as the fix. What the check asserts of the relay is unchanged.

## Out of scope

The relay itself, unless the cause turns out to be the engine's and not the recorder's; then say so to the pm in a `BLOCKED` line.
