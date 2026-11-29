Issue-Id: 703
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|states.map-runs|missing-screens
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Show a Step Functions execution's Distributed Map runs

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 86 leaves task 10 of its requirement out: a Distributed Map's map runs. An execution's page shows its history
but not the map runs a Distributed Map state started, their item counts or their failure tolerance, and Studio
cannot change a map run's concurrency or tolerance. The reference is the same requests sent straight to aws-emulator 1.0.757 (probes of issue 86, `.pm/issue-86/probe/`, kept in the main checkout; `requirement.md` of issue 86, section 1).

## Evidence

- An execution `m1` of a machine `y-map` with a Distributed Map state; `list-map-runs --execution-arn
  …:execution:y-map:m1` → 200 with one map run `…:mapRun:y-map/…:…` and its `stateMachineArn` (`probe-3.log`).
- `DescribeMapRun` and `UpdateMapRun` are operations of the same model; the sweep of `probe-0.log` shows the emulator
  knows them (400 for a missing argument, no 501).

## Steps to Reproduce

1. Start an emulator; make and run a machine with a Distributed Map state with the AWS CLI.
2. Open the execution's page in Studio.
3. Its map runs are not shown.

## Expected

- An execution's page lists its map runs; a map run's page shows its status, item counts, concurrency and tolerated
  failures as `DescribeMapRun` gives them, and they can be changed with `UpdateMapRun`, which the emulator reports.
- 501 is shown as "Not implemented by the emulator".

## Out of scope

Versions and aliases, activities, TestState, logging and tracing (their own issues).
