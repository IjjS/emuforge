# Integration tests and review

An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.

Write the integration tests in `emuforge-<id>` on `feat/<id>` from the scenarios confirmed before the build.
For each integration scenario in the files listed in `test-criteria.md`, write a test of its kind (for Studio,
a browser check or a request check). Commit the tests, support and manifest rows as
`tests/integration/AGENTS.md` says. You author the integration tests, the worker implements the product change
and rev reviews the tests against the confirmed criteria.
Record the reason for each scenario left out in the criteria when known before the build, and in the closing
report. When you cannot tell whether to leave one out, stop with
`BLOCKED i<id>-plan decision-needed integration <scenario>`.

With `plan_context: split`, work through one service's confirmed scenarios at a time. Use
`test-criteria/integration.md` as one group for scenarios of no service. Read the criteria for the current
group and the shared material it needs. Finish and commit the group's tests, support changes and manifest
rows before moving on. If another group remains, [record state and hand over for `reset tests-service`](state.md)
before opening its criteria. After the last group, continue to the focused run and tests review below.

Run the affected check IDs with `pm-check emuforge-<id> --checks <id>…` before the review. Include IDs exercised
by changed support. Only the owner's request authorizes a local run of a `full`-tier check, including by ID.
Record cases excluded from the run and why. If no affected ID is runnable, give the reviewer that reason with
the integration changes. Handle failures by cause ([Whole check](whole-check.md)) and record the reason before retrying.

Open `REVIEW tests r1 <integration diff> <test-criteria index> <focused run record>`. Limit the diff to
`tests/integration/` against the branch's merge base with main. Include the record from `output/checks/`
for the submitted tests and cite any omission reasons. Rev reads the index and each listed file. Fix adopted findings on `feat/<id>`, run the affected IDs
on the revised tests, and include the new record in the [next tests round](reviews.md#a-review-round).

After the tests review passes, [record state and hand over for reset](state.md) before the whole check.

## Omit the stage

To omit this stage, include the line `Integration review: omitted - <reason>` in the pre-build
`test-criteria.md` index confirmed in the plan set. The issue branch must have no changes under `tests/integration/`
against its merge base with main and no tests round. The whole check is still required.
