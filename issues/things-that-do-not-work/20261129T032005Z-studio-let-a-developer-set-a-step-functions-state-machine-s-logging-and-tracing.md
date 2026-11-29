Issue-Id: 704
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|states.logging-tracing|missing-fields
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Let a developer set a Step Functions state machine's logging and tracing

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 86 leaves task 11 of its requirement out: a state machine's logging and tracing. Its machine page shows the
logging level and whether tracing is on, read-only, and its create and edit forms leave `loggingConfiguration` and
`tracingConfiguration` out. The reference is the same requests sent straight to aws-emulator 1.0.757 (probes of issue 86, `.pm/issue-86/probe/`, kept in the main checkout; `requirement.md` of issue 86, section 1).

## Evidence

- `create-state-machine … --logging-configuration level=ALL,includeExecutionData=true,destinations=…` → 200;
  `--tracing-configuration enabled=true` → 200; describe shows both (`probe-1.log`).
- `update-state-machine … --logging-configuration level=ERROR` with no destination → 400
  `InvalidLoggingConfiguration` "Must specify exactly one Log Destination."; `--tracing-configuration enabled=true` →
  200 (`probe-1.log`).

## Steps to Reproduce

1. Start an emulator and open Studio's Create state machine, then a machine's Edit.
2. Look for the logging level, its log group and tracing.
3. They are not in either form.

## Expected

- Create and Edit offer the logging level (with its log group chosen from the emulator's CloudWatch Logs and whether
  execution data is included) and tracing; the emulator reports what was set.
- A logging level without a destination is kept from being sent or shows the emulator's reason; 501 is shown as
  "Not implemented by the emulator".

## Out of scope

Versions and aliases, activities, TestState, map runs (their own issues); delivery of the logs themselves.
