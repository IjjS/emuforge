Issue-Id: 701
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|states.activities|missing-screens
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build Step Functions' activities: make, list and delete one, and stand in for its worker

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 86 leaves task 8 of its requirement out: Step Functions' activities. Studio cannot make, list or delete an
activity, or stand in for an activity's worker (take a task, send its success, failure or heartbeat), so a machine
with an activity Task state cannot be driven from Studio. The navigation's entry "Activities" leads to the area's page
for an entry without a screen. The reference is the same requests sent straight to aws-emulator 1.0.757 (probes of issue 86, `.pm/issue-86/probe/`, kept in the main checkout; `requirement.md` of issue 86, section 1).

## Evidence

- `create-activity --name p86-act --tags key=a,value=b` → 200 with `…:activity:p86-act`; the same name again → the
  same ARN; a name with a space → 400 `InvalidName` (`probe-3.log`).
- `list-activities` → 200 with the activity; `get-activity-task` → a task token; `send-task-success` with it → 200,
  and with a token whose task timed out → 400 `TaskTimedOut`; after `delete-activity` the list is empty
  (`probe-3.log`).

## Steps to Reproduce

1. Start an emulator; create an activity with the AWS CLI.
2. Open Studio's Step Functions and "Activities" in the navigation.
3. The page says there is no screen yet; the activity is not shown.

## Expected

- Activities made outside are listed with their name, ARN and creation time; one can be made (name rule, tags) and
  deleted from Studio, and the emulator reports it.
- For an execution waiting on an activity, Studio can take its task and send success with an output, failure with an
  error and cause, or a heartbeat; the execution's page then shows the result.
- 501 is shown as "Not implemented by the emulator".

## Out of scope

Versions and aliases, TestState, map runs, logging and tracing (their own issues).
