# Plan set

Write design, test criteria and breakdown together once the requirement review passes. With `plan_context: split`
in `brief.json`, start after [resuming from `reset requirement`](state.md). The module's `references/workflow.md`
and `references/test-criteria.md` say what each document holds.

An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.

- `design.md` is the design described by the module workflow and your brief. Omit it when the module's
  workflow skips design for this kind of issue.
- `test-criteria.md` is the index for scenarios derived from the requirement. The unit scenarios are each
  worker's end condition. The integration scenarios are the plan's and are written as tests after the build.
  Use the module's scenario kinds: for Studio, a browser check for a core scenario or to hold a reading
  inside a component or page, a request check for each request function and shape of input its screens
  give it, and a unit test for everything else. Record known omissions and their reasons here. Use the
  [integration omission line](integration-tests.md#omit-the-stage) when no integration changes are planned.
  An environment case (the emulator or engine stopped, killed, restarted, absent, unreachable or late)
  belongs to the `full` tier, which push runs and whole checks leave out.
- `breakdown.md` is the index of units and their landing order. Each unit's file names its one-line summary,
  owned files, base and assigned scenarios or check IDs.

## Stage document layout

Keep short requirements and designs in `requirement.md` and `design.md`. When one carries a table with a row
per check, scenario or unit, put its detailed rows in `requirement/<unit or service>.md` or
`design/<unit or service>.md` and keep shared material and a list of those files in the index.
In a requirement written before the cut, split by service or group the eventual units can refer to.

- `test-criteria.md` lists the files under `test-criteria/` and contains shared context, issue-wide coverage
  and any tests-stage omission line. Use `test-criteria/<unit>.md` for that unit's scenarios and
  `test-criteria/<service>.md` for integration scenarios organized by service. Use `test-criteria/integration.md`
  for integration scenarios of no service. Keep each scenario in one file.
- `breakdown.md` lists the files under `breakdown/` and records the shared landing order.
  Each `breakdown/<unit>.md` holds that unit's details and points to its assigned criteria.
- Reviewers read each submitted index and all the files it lists. Worker briefs name only their unit's
  files where a stage document is split, plus any short shared requirement or design and `decisions.md`.

## The cut

- A unit is `e<n>` (engine, CLI, IAM, Verify) or `s<n>` (Studio), never both; an issue has as many of each as its
  size asks. No unit takes more than a day.
- Units with overlapping owned files are sequential: the later one is stacked on the earlier
  (`--base feat/<id>-<unit>`).
- You decide the cut. When you cannot, stop with `BLOCKED i<id>-plan decision-needed cut <what the work is>`; the
  `pm` decides.

## Review

Send one round:
`REVIEW plan-set r1 .pm/issue-<id>/design.md .pm/issue-<id>/test-criteria.md .pm/issue-<id>/breakdown.md`.
Leave out the design path if the workflow skips it. A `revise` names the file of each P1. Fix those
and submit the [next review round](reviews.md#a-review-round). On `pass`, [record state and hand over for reset](state.md)
before starting the build.
