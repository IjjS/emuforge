Issue-Id: 914
Issue-Severity: MEDIUM
Issue-Module: harness
Issue-Kind: bug
Issue-Source: worker
Issue-Key: harness|workflow-full|integration-bound-below-the-measured-time
Issue-Check-Ids:
Issue-Commit: 8a4f4f8ec900caa1af25ab2e3fc35cc03fbbe155

# Raise the bounds of the workflow full above the time its integration step takes

> Identified against commit `8a4f4f8ec900caa1af25ab2e3fc35cc03fbbe155`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The step `integration` of `.github/workflows/full.yml` has a bound of 60 minutes and its job 150, set from a step of 8.7
minutes (run 43861083645). The same step of `main.yml`, with every service selected, now takes more than 70 minutes,
and `full.yml` runs all of its checks and the tier `full` besides (73 manifest rows at the commit above). A run of
`full` would be cut at its bound before its checks end, so the only run that holds the tier `full` on GitHub cannot
pass.

The file's own rule is a bound of at least twice the longest time the step took, in whole half hours.

## Evidence

- Step times read with `gh run view <run> --json jobs`, every service selected:
  - https://github.com/IjjS/emuforge/actions/runs/52521573010 (push `0ddf81b7`): `integration` 72m 52s, ended by
    itself; `studio-unit` 37m 39s; the other steps 6.0 minutes.
  - https://github.com/IjjS/emuforge/actions/runs/53132343497 (push `ca4199e6`): `integration` cut at 75 minutes;
    `studio-unit` 55m 06s; the other steps 7.5 minutes.
  - https://github.com/IjjS/emuforge/actions/runs/53139336280 (push `7d8733f4`): `integration` cut at 75 minutes;
    `studio-unit` 64m 00s; the other steps 8.0 minutes.
- The cut runs are estimated at about 78 and 80 minutes, from the time the checks they had not reached took in the
  other run.
- `gh run list --workflow full.yml` listed no run on 2027-01-02, so the time of the step with the tier `full` has not
  been measured on the runner. That the step would be cut is inferred from the times above.

## Steps to Reproduce

1. Read `timeout-minutes` of the step `integration` in `.github/workflows/full.yml`: 60.
2. Compare it with the times above of the same step of `main.yml`, which runs fewer checks.
3. Only the owner starts the workflow `full`; a run of it shows the cut.

## Expected

- The bound of the step `integration` of `full.yml` is at least twice the longest all-service time measured in
  `main.yml`, with an allowance for the tier `full`, in whole half hours.
- The job's bound holds that step and the preparing steps and is under 360 minutes.
- The section "Bounds" of the file's head comment names the runs the bounds were set from.

## Out of scope

The checks themselves; the jobs and bounds of `main.yml` (issues 849 and 913); starting a run of `full`, which only the
owner does.
