Issue-Id: 792
Issue-Severity: MEDIUM
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|pm-check.studio-unit|no-bound-on-a-hung-step
Issue-Check-Ids:
Issue-Commit: 88bdb3974b1f0e54bc87c57fead1785778b85c11

# End a check step that hangs, and let the pm stop a check

> Identified against commit `88bdb3974b1f0e54bc87c57fead1785778b85c11`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Twice on 2026-12-05 the fast check of issue 77's unit `s2` hung in its `studio-unit` step: one test file of the
unit (`route53/pages/create-zone-page.test.tsx`) never ended, a Vitest worker ran at 100 percent CPU with growing
memory, and the step's log went silent. `pm-check` has no bound on the step, so the check ran for over an hour the
first time and held one of the three Vitest slots until a person stopped it.

`pm-check <worktree> --stop`, the harness's own way to end it, could not be run by the unit's plan nor by the pm:
the session's permission classifier refused it in both panes, and the owner ran it by hand both times. Stopping a
process by pid or by name is forbidden, so nothing else was tried.

## Evidence

- `.pm/run/events.log`, 2026-12-05 22:46 to 2026-12-06 00:30: the two checks of `emuforge-77-s2` (pm_check_pid
  32670, then 41495), the `EVENT check still ...` lines, and the plan's two `BLOCKED i77-plan depends s2 hung fast check` reports.
- `.pm/issue-77/state-plan.md` (entries of the two hangs): the worker pid, its CPU and memory, the last written
  line of `emuforge-77-s2/output/logs/check-studio-unit.log`.

## Steps to Reproduce

1. In a unit worktree, add a unit test that never settles (an `act` or `waitFor` loop without end).
2. Run `pm-check <worktree>`: the `studio-unit` step does not end.
3. From the plan's pane or the pm's session, run `pm-check <worktree> --stop`: refused by the permission classifier.

## Expected

- A step that writes nothing and does not end is ended by `pm-check` itself after a bound set from the step's
  measured time, recorded as failed with the file that was running, and its slot is freed.
- The pm, and a plan for a unit of its own issue, can stop a check of their own with `pm-check --stop` without
  the owner's hand; how that is permitted is the owner's to decide (a permission rule of the session, or another way).

## Out of scope

The unit test that hung (issue 77's unit `s2` fixes it). Bounds of the integration step and of the workflows on
GitHub Actions.
