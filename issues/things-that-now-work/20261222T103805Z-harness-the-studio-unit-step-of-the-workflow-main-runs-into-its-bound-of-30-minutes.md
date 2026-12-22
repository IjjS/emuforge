Issue-Id: 837
Issue-Severity: MEDIUM
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|workflow-main|studio-unit-bound-of-30-minutes-is-too-tight
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: ed4ba432b5a23fb17e44a66fc8a6a2d5db63171f

# The studio-unit step of the workflow main runs into its bound of 30 minutes

> Identified against commit `ed4ba432b5a23fb17e44a66fc8a6a2d5db63171f`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push of `68da120e` (the merge of issue 760, made on a branch that held
`main`, not behind it) failed: its step `studio-unit` was ended by its bound, `timeout-minutes: 30`
(`.github/workflows/main.yml` 157-161). No test is reported failed in the log before the step was cut.

The bound was set when the step took under 15 minutes. The unit suite has grown with every service (about 14 000
tests in 910 files now, three workers), and the step now takes two thirds of its bound in an ordinary run and all of
it in a slow one:

| Run | Push | `studio-unit` |
|---|---|---|
| 50828714092 | `5fc84a1f` | 15 min 11 s, passed |
| 50974714125 | `8b99f8f1` | 18 min 42 s, passed |
| 50983947631 | `a7e29358` | 19 min 15 s, passed |
| 50988204156 | `c4bf53cb` | 29 min 10 s, passed |
| 51021731611 | `68da120e` | ended at 30 min, failed |
| 51028160988 | `8df72496` | 20 min 19 s, passed |
| 51035082854 | `ed4ba432` | 18 min 20 s, passed |
| 51065442101 | `1906d114` | 28 min 58 s, passed |
| 51086596493 | `eb4a8bdd` | ended at 30 min, failed |

Not established: why two runs took half as long again as their neighbours (a slow hosted runner, or tests that
wait on something); the log of the cut run names no test as hanging.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/51021731611 (push `68da120e`, conclusion `failure`, failed step
  `studio-unit`: `The action 'studio-unit' has timed out after 30 minutes.`). Its step `services` selected every
  service (a shared component changed).
- Failed step's log, kept on the PM's machine: `.pm/run/ci-68da120e3.log`.
- Second run cut by the bound: https://github.com/IjjS/emuforge/actions/runs/51086596493 (push `eb4a8bdd`, the merge of issue 761, made behind `main` by 17 paths; conclusion `failure`, failed step `studio-unit`, the same line). Log: `.pm/run/ci-eb4a8bddc.log`. Its step `integration` did not run, so the merged result of issue 761 has no run of its integration checks on GitHub Actions yet.
- The step times above, read with `gh run view <id> --json jobs`.

## Steps to Reproduce

Push `main` and read the time of the step `studio-unit`; it ends at 30 minutes when the hosted runner is slow.

## Expected

The bound of `studio-unit` is a fixed number set from the measured times with room for a slow runner and for the
suite's growth, the job's own bound (`timeout-minutes: 125`) and the comment at lines 28-29 follow it, and a push
run does not fail on the bound while its tests pass. If the step's time can be cut (more workers on the hosted
runner, or the unit run limited to what a push touched as the integration step is), say so in the plan; the pm
decides.

## Out of scope

The tests themselves; the local `pm-check`.
