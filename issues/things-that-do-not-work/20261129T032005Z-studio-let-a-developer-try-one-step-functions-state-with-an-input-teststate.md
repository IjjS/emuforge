Issue-Id: 702
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|states.test-state|missing-screen
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Let a developer try one Step Functions state with an input (TestState)

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 86 leaves task 9 of its requirement out: trying one state with an input (`TestState`). A developer writing a
definition cannot see from Studio what one state does with an input (its output, its next state, the data after each
of its paths) without making and running a whole machine. The reference is the same requests sent straight to aws-emulator 1.0.757 (probes of issue 86, `.pm/issue-86/probe/`, kept in the main checkout; `requirement.md` of issue 86, section 1).

## Evidence

- `test-state --definition <a Pass state> --input {"a":1}` → 200 `{"output":"{\"x\":1}","status":"SUCCEEDED"}`;
  with `--inspection-level DEBUG` → `inspectionData` with `input`, `afterInputPath`, `afterParameters`, `result`,
  `afterResultSelector`, `afterResultPath` (`probe-3.log`).
- A Choice state → `nextState`; a definition with an unknown `Type` → 400 `InvalidDefinition`
  "SCHEMA_VALIDATION_FAILED: …" (`probe-3.log`).

## Steps to Reproduce

1. Start an emulator and open Studio's Step Functions.
2. Look for a way to test one state with an input.
3. There is none.

## Expected

- A developer enters one state's definition and an input (and a role when the state needs one), chooses the
  inspection level, and sees the status, the output or the error and cause, the next state, and at DEBUG the data
  after each path, as the emulator answers.
- A definition the emulator refuses shows its reason; 501 is shown as "Not implemented by the emulator".

## Out of scope

Versions and aliases, activities, map runs, logging and tracing (their own issues).
