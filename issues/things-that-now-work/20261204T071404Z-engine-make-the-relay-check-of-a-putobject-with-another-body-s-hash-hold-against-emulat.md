Issue-Id: 753
Issue-Severity: HIGH
Issue-Module: engine
Issue-Kind: bug
Issue-Source: finder
Issue-Key: engine|relay-s3-put-object-streams-body|emulator-1-0-1046-mismatched-body-hash-status
Issue-Check-Ids: engine.relay-s3-put-object-streams-body
Issue-Commit: 464f24b85e6338f31c3d4a85f8313e17ee7c83fd

# Make the relay check of a PutObject with another body's hash hold against emulator 1.0.1046, where the status compared is 400 on one side and 403 on the other

> Identified against commit `464f24b85e6338f31c3d4a85f8313e17ee7c83fd`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run on GitHub Actions of the push of `main` at `c3aecca3` (the merge of issue 749, made behind `main` by one
path) failed on one check, `engine.relay-s3-put-object-streams-body`, and on nothing else: the three IAM checks of
issue 749 passed there, and so did `studio.kms-rotate-key`. The run built its emulator on package 1.0.1046; the
machine's image, and every whole check run locally that day, was 1.0.1036, where this check passed.

The check sends a `PutObject` whose `x-amz-content-sha256` is the hash of other bytes than its body, through the
engine and directly, and compares the two answers (`matches_direct`); that comparison did not fail. What failed is
the line after it, `tests/integration/engine/tests/relay.rs` line 153, which asserts that the engine's status is
403: it was 400. So the engine relayed what the emulator answered, and the emulator of 1.0.1046 appears to refuse
a mismatched body hash with 400 where the one of 1.0.1036 answered 403. This reading is from the log alone; it
is not reproduced locally yet (the machine's image is being refreshed).

The run selected every service (a shared path changed).

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/47280878761 (conclusion `failure`, job `check`, step
  `integration`), saved as `.pm/run/ci-c3aecca33.log`.
- Lines 174 to 179 of that log:
  `assertion failed at tests/relay.rs:153:9: assertion left == right failed: PutObject k2 with the hash of other bytes: status`,
  `left: 400`, `right: 403`; line 1368: `relay fidelity 24/25 emulator 1.0.1046`.
- Lines 9 and 10: `emulator image aws-emulator:it-… 1.0.1046`; `machine image 1.0.1046 (not compared)`.
- The same check passed on 1.0.1036: `.pm/run/main-check-20261204-1036-integration.log` and
  `emuforge-749/output/logs/check-integration.log`.

## Steps to Reproduce

1. Refresh the machine's emulator image to 1.0.1046 or later (`pm-emulator-image refresh`, the pm's).
2. Run the check `engine.relay-s3-put-object-streams-body`.

## Expected

- The check holds against the emulator as it answers now: what it asserts of the refusal of a mismatched body
  hash is what the emulator answers directly (the engine's answer equal to the direct one, nothing stored), not a
  status fixed in the test, or the status the present emulator gives if the requirement finds a fixed one is
  still right.
- If the engine itself decides this status anywhere, the requirement says so and the fix is there.
