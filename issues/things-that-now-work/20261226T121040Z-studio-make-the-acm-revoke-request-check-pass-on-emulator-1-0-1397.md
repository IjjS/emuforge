Issue-Id: 877
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|acm.revoke-certificate|ci-failure
Issue-Check-Ids: studio.acm-request-detail studio.acm-request-revoke studio.acm-list-certificates
Issue-Commit: 078004634f528a473e9a02da3d19ac6c3ddaed73

# Make the ACM revoke request check pass on emulator 1.0.1397

> Identified against commit `078004634f528a473e9a02da3d19ac6c3ddaed73`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run on GitHub Actions of the push of `07800463` (the merge of issue 88, Certificate Manager's first screens) failed in its integration step on one check, `studio.acm-request-revoke`: Studio's `RevokeCertificate` request was answered 400 and the check ended `RequestError: RevokeCertificate failed: other.` The run used aws-emulator 1.0.1397; issue 88's whole check passed the same check on 1.0.1393, so the emulator's answer to the check's revocation probably changed between the two versions. Whether the check's fixture, the check's expectation or Studio's request is at fault is not yet known. The closing report of issue 88 notes that the emulator refused a revocation before an export, so its fixtures export first.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/51936965870 (conclusion `failure`; `studio-unit` passed, `integration` failed). The merge was not made behind `main`.
- Services the run selected: every service's checks (the push changed shared paths).
- Emulator of the run: `aws-emulator 1.0.1397` (the log's line `integration: emulator 1.0.1397 … answers`).
- Failing lines (the pm's copy of the failed step's log, `.pm/run/ci-078004634.log`, not tracked):

```
studio: failed  studio.acm-request-revoke (10.3s)  RequestError: RevokeCertificate failed: other.
[ 10.069s] studio request: GET /__emuforge/session -> 200
[ 10.074s] studio request: POST / -> 400
[ 10.250s] verdict failed RequestError: RevokeCertificate failed: other.
```

- Every other check of the run passed.

## Steps to Reproduce

1. Build the emulator image on package 1.0.1397 (`pm-emulator-image refresh`).
2. Run the check `studio.acm-request-revoke` (`pm-check --checks studio.acm-request-revoke`).
3. The revocation is answered 400.

## Expected

- The cause is found by calling the emulator 1.0.1397 directly with the check's own steps (request or import, export, revoke) and reading its 400 answer.
- `studio.acm-request-revoke` passes on the current emulator, asserting what the emulator answers; a change of the confirmed check is the pm's decision, with its reason recorded.
- If Studio's revoke action sends something the emulator now refuses, Studio is corrected and a unit test holds it.

## Out of scope

- Changing what the emulator answers.
- The other Certificate Manager checks, which passed.
