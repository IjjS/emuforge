Issue-Id: 903
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|emulator-1.0.1414|cloudfront-rich-and-kinesis-encryption-choices
Issue-Check-Ids: studio.cloudfront-request-rich studio.kinesis-request-encryption-choices
Issue-Commit: 0f8a8554a06c326dccfbfb1b706b2a09b608ef4a

# Make the CloudFront rich request and the Kinesis encryption choices agree with the emulator on 1.0.1414

> Identified against commit `0f8a8554a06c326dccfbfb1b706b2a09b608ef4a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push of `d724938d` (the merge of issue 176, not made behind `main`) failed
its integration step on two request checks; the other 1,392 request checks passed. The run built its emulator
on package 1.0.1414; every local record so far is on 1.0.1407, where both checks pass.

- `studio.cloudfront-request-rich`: Studio's `POST /2020-05-31/distribution` for the rich distribution was
  answered 400, and the check ended `RequestError: CreateDistribution failed: other.` The log does not hold the
  emulator's reason.
- `studio.kinesis-request-encryption-choices`: the list of KMS key choices holds the emulator's own default
  keys (`alias/aws/dynamodb`, `alias/aws/elasticfilesystem`, `alias/aws/sqs`, `alias/aws/s3`, ...) beside the
  seeded key, 90 lines more than the check expects.

Each is either a product fault that 1.0.1414 shows (a request the emulator now refuses; choices that should
not offer keys a stream cannot use) or a check that rested on what 1.0.1407 answered. The issue finds out which,
per check, against the emulator on 1.0.1414, and corrects that side. Issue 176 changed the shared KMS key
choices (`studio/src/providers/aws/area/components/kms-key-choices.ts`); whether that change or the emulator's
is what the Kinesis check meets is part of the finding.

The services the run selected: every service (the push changed shared paths).

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/52197186597 (integration step failed after 68 minutes; unit
  step passed).
- `.pm/run/evidence/ci-d724938d9-1.0.1414-two-failures.log`: the end of the step's log with both checks' own
  logs (`integration: request checks 1392 passed of 1394`, `emulator 1.0.1414`).

## Steps to Reproduce

1. Build the machine's emulator image on package 1.0.1414 (`pm-emulator-image refresh`).
2. Run the two checks by ID in a worktree of `main`.

## Expected

Both checks pass on 1.0.1414 for the right reason: where Studio is at fault it is corrected and the check keeps
its expectation; where the check assumed an answer of the older emulator it is corrected with the reason
recorded, and compares Studio with the emulator's direct answer instead of a fixed list.

## Out of scope

Other services' checks, the Firehose screens, and anything a whole run on 1.0.1414 shows beyond these two checks
(filed on its own).
