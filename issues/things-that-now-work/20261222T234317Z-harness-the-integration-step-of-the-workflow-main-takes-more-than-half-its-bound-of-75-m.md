Issue-Id: 849
Issue-Severity: HIGH
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|workflow-main|integration-step-past-half-its-bound
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 24294710820b3174a39974de2e4eede70118bd3f

# The integration step of the workflow main takes more than half its bound of 75 minutes

> Identified against commit `24294710820b3174a39974de2e4eede70118bd3f`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push of `02ca99e8` (the fix of issue 837) passed, and its step `integration`
took 39 min 47 s (23:00:33Z to 23:40:20Z on 2026-12-22) with every service selected: 677 request checks and 347
browser checks on the emulator 1.0.1358. The step's bound is `timeout-minutes: 75`, so the step took more than half
of it (37.5 minutes). The comment at the head of `.github/workflows/main.yml` still names 25 min 42 s as the longest
all-service time the bound was set from.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/51187166268 (conclusion `success`); its step `services`
  printed `every service: .github/workflows/main.yml is shared by the services (1 path)`.
- Step times read with `gh run view 51187166268 --json jobs`; the log is kept on the PM's machine at
  `.pm/run/ci-02ca99e87.full.log`.
- A second run past half the bound: https://github.com/IjjS/emuforge/actions/runs/51203936614 (push `34831568`, the
  merge of issue 103, every service selected, conclusion `success`): `integration` took 38 min 22 s.
- A third: https://github.com/IjjS/emuforge/actions/runs/51295943303 (push `01410f89`, the merge of issue 513, every
  service selected, conclusion `success`): `integration` took 39 min 8 s.

## Steps to Reproduce

Push a change of a shared path to `main` and read the time of the step `integration`.

## Expected

The bound of the step `integration` is raised from the measured time by the rule the file states (at least twice
the longest time), and the job's bound and the head comment follow it.

## Out of scope

The checks themselves; `full.yml`.
