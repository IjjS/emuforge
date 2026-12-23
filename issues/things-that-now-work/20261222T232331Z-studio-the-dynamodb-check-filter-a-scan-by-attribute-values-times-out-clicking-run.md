Issue-Id: 848
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|dynamodb|filter-a-scan-run-click-times-out
Issue-Check-Ids: studio.dynamodb-filter-a-scan-by-attribute-values
Issue-Commit: 02ca99e8752f3d1c65290756180015aff7eda61c

# The DynamoDB check filter-a-scan-by-attribute-values times out clicking Run

> Identified against commit `02ca99e8752f3d1c65290756180015aff7eda61c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The whole check of `main` on the emulator image 1.0.1358 (`pm-check .`, started at `2b3346dd`, the run after the
image changed from 1.0.1357) did not pass: of 347 browser checks one failed, and all 677 request checks passed.
The failed check is `studio.dynamodb-filter-a-scan-by-attribute-values`. Its fourth criteria line (remove the first
condition and set the other to five conditions in turn, each followed by "Run") failed after 11 seconds: a click on
the button "Run" of the form "Read items" waited 10 seconds for the button to be visible, enabled and stable and
timed out. The three lines before it and the three after it held, so "Run" worked before and after in the same
page.

The same check passed in the whole check of `main` on 1.0.1357 at `cf52cfa7` (2026-12-22).

Not established: which of the five conditions of the line was being run; whether the button was disabled (a read
still in flight) or moving; whether the emulator's answer changed in 1.0.1358 or the machine was slow (two other
issues' checks and unit runs were going at the time). No second run was made (issue 569).

## Evidence

- `pm-check .` on `main`: `NOT PASSED commit=2b3346ddc scope=main failed=['integration']`; integration log kept on
  the PM's machine at `.pm/run/evidence/main-1.0.1358-check-integration-20261223.log`.
- The check's own log: `.pm/run/evidence/main-1.0.1358-dynamodb-filter-a-scan.log`:

  ```
  locator.click: Timeout 10000ms exceeded.
    - waiting for getByRole('tabpanel').getByRole('form', { name: 'Read items', exact: true }).getByRole('button', { name: 'Run', exact: true })
    - locator resolved to <button type="submit" ...>
    - attempting click action
      - waiting for element to be visible, enabled and stable
  ```

- The same check passed (14.3 s) on the same emulator version 1.0.1358 in the run of the push of `02ca99e8` on GitHub
  Actions, https://github.com/IjjS/emuforge/actions/runs/51187166268, which points away from a changed answer of the
  emulator and toward a wait that depends on the machine's speed.

## Steps to Reproduce

With the emulator image 1.0.1358, run the check `studio.dynamodb-filter-a-scan-by-attribute-values`; if it passes
alone, run it while the machine is busy and read which condition of the fourth line leaves "Run" not clickable.

## Expected

The cause is named (the screen leaves "Run" disabled or unstable after one of the five conditions, an answer of the
emulator that changed, or a wait in the check that depends on the machine's speed) and fixed where it lies; the
check passes on the current emulator image.

## Out of scope

The other DynamoDB checks, which passed.
