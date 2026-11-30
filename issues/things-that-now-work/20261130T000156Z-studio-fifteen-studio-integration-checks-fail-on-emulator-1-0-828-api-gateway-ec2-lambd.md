Issue-Id: 721
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|integration-checks|emulator-1.0.828-behaviour
Issue-Check-Ids: studio.apigateway-test-a-method-shows-answer-and-log studio.apigateway-create-method-with-a-lambda-gives-the-permission studio.apigateway-create-method-refusals-leave-nothing-half-made studio.ec2-launch-and-retype-follow-the-vpc-and-the-zone studio.lambda-function-delete-removes-functions-from-the-emulator studio.lambda-function-list-shows-what-the-emulator-holds studio.lambda-function-list-rereads-on-open-and-refresh studio.lambda-function-list-filter-matches-the-start-of-a-name studio.lambda-function-list-actions-lead-to-their-routes studio.lambda-function-screens-talk-only-to-the-engine studio.lambda-layer-publish-refused studio.lambda-values-break-where-they-can-be-read studio.s3-upload-shows-the-emulator-refusal studio.lambda-function-create-appears-in-the-emulator studio.lambda-environment-variables-are-listed-by-key
Issue-Commit: 773b45455fc5f4dfaf850f74db13da5e77474175

# Fifteen Studio integration checks fail on emulator 1.0.828 (API Gateway, EC2, Lambda, S3)

> Identified against commit `773b45455fc5f4dfaf850f74db13da5e77474175`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The push run of `3392b5cd` (issue 699's merge) failed its step `integration` with 15 Studio checks: three of API
Gateway ("the lines of the shown log that name a method and a resource"), one of EC2, eight of Lambda (the function
list's and delete's criteria lines, the layer publish refusal, the values' wrapping) and three of S3 (the copy into a
bucket of 1000 objects, the two upload refusals). The run built and used emulator 1.0.828. Issue 699's own whole
check, with every service's checks, passed the same commit's branch on the machine's image 1.0.757 a few hours
before (`.pm/archive/699/report.md`). So the newer emulator is the likely cause, not the merge; that is shown for one
check only: on the machine's image refreshed to 1.0.828, `studio.s3-copy-object-bucket-limit` fails because the copy
into a bucket of 1000 objects is no longer refused (issue 679's focused run). The other fourteen have not been
reproduced locally and may differ in cause (the emulator's behaviour, or the runner).

The same run failed `studio-unit` in seven files of EC2 and VPC pages; that is issue 696 (waits a slow runner
outruns), and the run's url is added there.

## Evidence

https://github.com/IjjS/emuforge/actions/runs/46320944079 (services: every service's, a shared path changed). Log
`.pm/run/ci-3392b5cd4.log`: "integration: emulator image … 1.0.828"; the 15 `studio: failed` lines. Local:
`emuforge-679/output/integration/logs/studio.s3-copy-object-bucket-limit.log` and
`emuforge-679/output/checks/focused-48-68294ea2.json` (47 of 48 passed on 1.0.828). Issue 679 changes
`studio.s3-copy-object-bucket-limit` itself on the pm's decision (`.pm/issue-679/decisions.md`, 2026-11-30); the
other fourteen are this issue's.

## Steps to Reproduce

1. With the machine's image at 1.0.828 (`pm-emulator-image status`), run the fifteen ids with
   `pm-check <worktree> --checks <ids>`.
2. For each failure read its log under `output/integration/logs/` and probe the emulator for the behaviour the
   failing line asserts.

## Expected

For each check the cause is found by a probe of 1.0.828. Where the emulator's behaviour changed, the check (and
the screen, if it showed a value that is gone) follows the emulator; where Studio is at fault, Studio is fixed. The
fifteen pass on 1.0.828 and `main`'s push run is green.

## Out of scope

The `studio-unit` failures of the same run (issue 696). Pinning the emulator's version.
