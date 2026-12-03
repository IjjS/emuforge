# Integration tests and review

Write the integration tests in `emuforge-<id>` on `feat/<id>` from the scenarios confirmed before the build.
For each integration scenario in the files listed in `test-criteria.md`, write a test of its kind (for Studio,
a browser check or a request check). Commit the tests, support and manifest rows as
`tests/integration/AGENTS.md` says. You author the integration tests, the worker implements the product change
and rev reviews the tests against the confirmed criteria.
Record the reason for each scenario left out in the criteria when known before the build, and in the closing
report. When you cannot tell whether to leave one out, stop with
`BLOCKED i<id>-plan decision-needed integration <scenario>`.

Run the affected check IDs with `pm-check emuforge-<id> --checks <id>…` before the review. Include IDs exercised
by changed support. Only the owner's request authorizes a local run of a `full`-tier check, including by ID.
Record cases excluded from the run and why. If no affected ID is runnable, give the reviewer that reason with
the integration changes. Handle failures by cause ([Whole check](whole-check.md)) and record the reason before retrying.

Open `REVIEW tests r1 <integration diff> <test-criteria index> <focused run record>`. Limit the diff to
`tests/integration/` against the branch's merge base with main. Include the record from `output/checks/`
for the submitted tests and cite any omission reasons. Rev reads the index and each listed file. Fix adopted findings on `feat/<id>`, run the affected IDs
on the revised tests, and send the next tests round.

After the tests review passes, [record state and hand over for reset](state.md) before the whole check.

## Omit the stage

To omit this stage, include the line `Integration review: omitted - <reason>` in the pre-build
`test-criteria.md` index confirmed in the plan set. The issue branch must have no changes under `tests/integration/`
against its merge base with main and no tests round. The whole check is still required.
