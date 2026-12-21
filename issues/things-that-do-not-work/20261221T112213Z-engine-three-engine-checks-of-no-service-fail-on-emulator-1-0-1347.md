Issue-Id: 807
Issue-Severity: HIGH
Issue-Module: engine
Issue-Kind: bug
Issue-Source: finder
Issue-Key: engine|relay-checks|fail-on-emulator-1.0.1347
Issue-Check-Ids: engine.relay-s3-not-implemented-passes-501, engine.relay-unsigned-request-matches-direct, engine.product-relay-signs-a-made-up-key-with-the-emulators-key
Issue-Commit: f29931ec6bbb9e493e8e99f6782e2e8e7cf66ba1

# Three engine checks of no service fail on emulator 1.0.1347

> Identified against commit `f29931ec6bbb9e493e8e99f6782e2e8e7cf66ba1`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Three checks of no service, which every whole check and every push run holds, fail against emulator 1.0.1347 and
passed against 1.0.1046. Nothing of the engine changed between the two runs; what changed is what the emulator
answers. Each has to be traced to one of two causes before it is touched: the check holds a value of the emulator's
word for word (a status, a code, a body), which `tests/integration/AGENTS.md` forbids and the check then reads from
the emulator in the run; or the engine no longer relays the answer as the emulator gives it, which is a fault of the
engine. Issue 754 (open, MEDIUM) names the first cause for three relay checks, `engine.relay-unsigned-request-matches-direct`
among them; say in the report what of issue 754 this issue's change settles.

While these fail, no issue branch passes its whole check on the machine's image and no push run on a runner that
builds the same package passes.

## Evidence

- `pm-check .` on `main` at `f29931ec`, by hand after `EVENT emulator-image refreshed 1.0.1046 -> 1.0.1347`
  (2026-12-21): NOT PASSED, step `integration`, emulator 1.0.1347 commit `1d9d03cee5bd50cb739089e342444d833cf4039b`.
  The same tree passed on 1.0.1046 (the whole checks of issues 77, 670 and 758, 2026-12-06).
- The run's log and record, kept on the PM's machine: `.pm/run/evidence/main-1.0.1347-check-integration-20261221T1850.log`,
  `.pm/run/evidence/main-1.0.1347-check-20261221T1850.json`.
- Failing lines of that log:
  - `engine.relay-s3-not-implemented-passes-501`: `assertion left == right failed: GetBucketMetadataTableConfiguration: status` (line 848).
  - `engine.relay-unsigned-request-matches-direct`: `GET / with Authorization: Bearer: normalized body through the engine (231 bytes) differs from direct (231 bytes) at byte 207` (line 854).
  - `engine.product-relay-signs-a-made-up-key-with-the-emulators-key`: `expect(received).toEqual(expected) // deep equality` (lines 737, 932).

## Steps to Reproduce

With the machine's image at 1.0.1347: `pm-check <checkout> --checks engine.relay-s3-not-implemented-passes-501 engine.relay-unsigned-request-matches-direct engine.product-relay-signs-a-made-up-key-with-the-emulators-key`.

## Expected

The three checks pass on the emulator of the run for the behavior they name, hold no value of the emulator's word
for word, and a fault of the engine they show, if any, is fixed in the engine.

## Out of scope

The Studio checks that fail in the same run (issue 808). The rest of issue 754 that these three checks do not touch.
