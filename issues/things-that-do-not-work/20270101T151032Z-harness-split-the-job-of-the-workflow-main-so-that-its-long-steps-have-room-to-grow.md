Issue-Id: 913
Issue-Severity: MEDIUM
Issue-Module: harness
Issue-Kind: gap
Issue-Source: worker
Issue-Key: harness|workflow-main|one-job-has-no-room-for-its-two-long-steps
Issue-Check-Ids:
Issue-Commit: 8a4f4f8ec900caa1af25ab2e3fc35cc03fbbe155

# Split the job of the workflow main so that its long steps have room to grow

> Identified against commit `8a4f4f8ec900caa1af25ab2e3fc35cc03fbbe155`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The workflow `main` runs the engine steps, the Studio steps and the integration step one after another in one job.
Issue 849 set its two long steps by the rule of `full.yml` (at least twice the longest time, in whole half hours):
`integration` 180 minutes and `studio-unit` 150, with 20 for the rest, a job bound of 350. A job on a runner hosted
by GitHub ends at 360 minutes, so the next raise of either step does not fit: it is due when `integration` passes 90
minutes or `studio-unit` passes 75, and makes the job bound 380. Both steps grow with every service added.

The steps do not need each other's results, so one job also makes a push wait for the sum of both.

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
- The bounds and the sum are in the head comment of `.github/workflows/main.yml`, section "Time".

## Steps to Reproduce

1. Read the bounds of the steps `studio-unit` and `integration` and of the job in `.github/workflows/main.yml`.
2. Raise either step by half an hour and add 20 minutes for the remaining steps: the sum is over 360.

## Expected

- The step `integration` runs in a job of its own, which does not wait for the engine and Studio steps.
- Each job's bound is the sum of its steps' bounds by the rule the file states, and is under 360 minutes with room
  for at least one more raise of its long step.
- The run is a success only when every one of the nine steps exited 0, as now, and the steps `not-run` and
  `services` still print what they print now.
- The head comment and every guide that names the one job say what the file does.

## Out of scope

The checks themselves, making them faster or running them in parallel; the bounds of `full.yml` (issue 914).
