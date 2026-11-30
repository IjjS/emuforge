Issue-Id: 728
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|states|impl-86-p3
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Hold Step Functions' tags as pairs and keep one table of execution status types

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Two points of code in Studio's Step Functions that the implementation review of issue 86 found and that do not show on
a screen today:

- The tags are held as a plain `Record`. A tag key `__proto__` that the emulator holds is dropped without a sign, and
  integer-like keys are reordered, against "in the order the emulator gave them".
- The same table of execution status to Cloudscape status type is written three times.

## Evidence

Implementation review r1 of issue 86 (`.pm/issue-86/review-impl-r1.md`, kept under `.pm/archive/86/`), P3s not adopted:

- `studio/src/providers/aws/area/services/states/machine-api.ts:181-185`, `studio/src/providers/aws/area/services/states/pages/state-machine-page.tsx:89`, `studio/src/providers/aws/area/services/states/components/manage-tags-dialog.tsx:58`.
- `studio/src/providers/aws/area/services/states/components/execution-details.tsx:23`, `studio/src/providers/aws/area/services/states/components/executions-table.tsx:37`,
  `studio/src/providers/aws/area/services/states/components/express-result.tsx:17`.

## Steps to Reproduce

1. Start a fresh emulator; tag a state machine with the keys `10`, `2` and `__proto__` through the emulator's API.
2. Open the machine in Studio: `__proto__` is missing and `2` comes before `10`.

## Expected

- Tags kept as an ordered list of pairs (or a `Map`) up to the area's `tagChanges`, so every key shows in the
  emulator's order.
- One status table, beside the status words in `format.ts`.

## Out of scope

The area's tag editor's own model.
