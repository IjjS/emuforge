Issue-Id: 749
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|iam.roles-and-policies|checks-fail-on-emulator-1.0.1029
Issue-Check-Ids: studio.iam-role-create-appears-in-the-emulator studio.iam-role-screens-talk-only-to-the-engine studio.iam-request-read-a-policy
Issue-Commit: 57e353a721746b167c3ead13dd9cf181cbd5eb08

# Make IAM's role and policy screens hold against emulator 1.0.1036, where three of their checks fail

> Identified against commit `57e353a721746b167c3ead13dd9cf181cbd5eb08`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Three integration checks of IAM fail on `main` against the emulator the machine now holds, 1.0.1036, and failed the
same way on GitHub Actions against 1.0.1029; everything else of the suite passes (159 of 160 request checks, the
other browser checks). They passed against 1.0.828, the image before the refresh of 2026-12-04.

- `studio.iam-request-read-a-policy` (request check): "the document of an AWS managed policy: one JSON value".
- `studio.iam-role-create-appears-in-the-emulator` (browser check): 3 of 7 criteria lines failed.
- `studio.iam-role-screens-talk-only-to-the-engine` (browser check): 1 of 2 criteria lines failed.

What is not known yet, and is this issue's first work: what the emulator answers differently since 1.0.828 (the
reference is the same request sent straight to aws-emulator at both versions), and for each check whether Studio
sends or reads something the newer emulator no longer accepts or gives (a fault of Studio, to fix in Studio) or the
check asserts the emulator's own format word for word (the owner's rule of 2026-11-30: such a check reads the
expected value from the emulator or is removed with its reason). Whether one cause holds all three is not known.

Until this is fixed, a whole check that holds IAM's checks cannot pass, on this machine or on GitHub Actions.

## Evidence

- The whole check of `main` at `3a7c48e0` on 2026-12-04: `.pm/run/main-check-20261204-1036-integration.log`
  (`integration: emulator 1.0.1036`, the three `failed` lines, `request checks 159 passed of 160`) and
  `.pm/run/main-check-20261204-1036-last.json`.
- The run of the push of `88e2058c` on GitHub Actions, emulator 1.0.1029, step `integration`, the same three checks:
  https://github.com/IjjS/emuforge/actions/runs/47012744390 (failed steps' log: `.pm/run/ci-88e2058c7.log`). It
  selected every service (`.pm/bin/_pmlib.py` is shared by the services).
- The run of the push of `3a7c48e0` on GitHub Actions, emulator 1.0.1036, failed on the same three checks:
  https://github.com/IjjS/emuforge/actions/runs/47256419785.
- The run of the push of `57e353a7` on GitHub Actions, emulator 1.0.1036, failed on the same three checks:
  https://github.com/IjjS/emuforge/actions/runs/47256944667.

## Steps to Reproduce

1. `.pm/bin/pm-check <worktree> --checks studio.iam-request-read-a-policy
   studio.iam-role-create-appears-in-the-emulator studio.iam-role-screens-talk-only-to-the-engine` with the machine's
   image at 1.0.1036.

## Expected

- The three checks pass against emulator 1.0.1036, each for a reason the requirement states: a fault of Studio
  fixed in Studio, or a check that no longer asserts the emulator's own format.
- IAM's other checks and unit tests still pass.

## Out of scope

- The other services' checks, which pass. The emulator itself.
