Issue-Id: 744
Issue-Severity: HIGH
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|ci-not-run|list-line-read-as-steps
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 0e01ee2604113948d032b1e683282833cb7895a2

# The workflow's not-run step reads pm-check --list's new count line as step names and fails every push run

> Identified against commit `0e01ee2604113948d032b1e683282833cb7895a2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The push run of `da59a062` (issue 730's merge) failed in its first step, `not-run`, and ran nothing after it (every
Studio step then says `ci: cannot start bun`, the integration step that `output/ci/services.json` cannot be read:
both follow from the stopped set-up, not from the code).

Issue 730's harness part (unit h1) made `pm-check <checkout> --list` print one more line after the modules' lines:
`integration checks: 98 engine, 28 request, 533 browser; of them 71 of the tier full, 2 on request`.
`.github/ci not-run` reads the step names from that command's output (its function at `.github/ci:115`) and takes
the new line's parts for step names, so it refuses `.github/not-run.json`: "98 engine: a pm-check step the workflow
does not run, missing from `steps`", and the same for "28 request", "533 browser; of them 71 of the tier full" and
"2 on request".

The harness-engineer's report said `.github/ci` reads only `pm-scope --push --json`; the pm judged the change by
reading it and running `pm-check --list` and `pm-scope` once, and did not run `.github/ci not-run`. Nothing local
runs that step: `pm-check` does not, so the whole check of issue 730 passed.

## Evidence

https://github.com/IjjS/emuforge/actions/runs/46395998435, log `.pm/run/ci-da59a0625.log` (the four `not-run:` lines).
The run before, of `7f2af2f7`, passed every step: https://github.com/IjjS/emuforge/actions/runs/46378253582.

## Steps to Reproduce

1. On `main` at `da59a062` or later: `.github/ci not-run`. It prints the four lines and exits 1.

## Expected

`.github/ci not-run` exits 0 on `main` and still refuses a real fault of the list. Either the step-name reader takes
only the modules' lines of `--list`, or the count line is printed in a form the reader does not take for steps;
the one chosen is said in both scripts' docstrings. The engineer runs `.github/ci not-run` itself before
`UNIT READY`, and says whether a guard or a line of `pm-check`'s harness step should run it, so a change of
`--list` cannot break the workflow unseen again (the pm decides).

## Out of scope

The counts themselves (issue 730, R2.2). The workflows' steps.
