# Reviews

An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.

## A review round

A rev pane lives for one review round (owner, 2026-11-20). It is independent and receives paths, with no
argument for your decisions. The PM's `pm-brief plan` writes its brief. Every round uses the same brief,
kind, model and effort unless you override them. The [review file header and severity rules](../../pm-rev/references/protocol.md)
apply to each round.

1. Open a rev for it, with the round as its first prompt:
   `pm-pane new <id> rev --brief .pm/issue-<id>/brief-rev.md --text "REVIEW <stage> r<k> <submission>"` (pane
   `i<id>-rev`), then end your turn with `WAITING i<id>-plan review <stage> r<k>`. A `QUEUE` answer:
   `WAITING i<id>-plan room rev`, and the same command again on `EVENT room`.
2. Its `REVIEWED` line arrives as your next prompt. When `.pm/issue-<id>/review-<stage>-r<k>.md` is there, close the
   pane: `pm-pane close i<id>-rev`. When it is missing, send one line with `hc send <full-rev-name> "<one line>"`
   asking the pane to write it, and close it after.
3. For the next round, open a new pane. Use the next
   number to review a changed submission. `pm-merge` requires each stage's files to span r1 to its last round.

Round 1 covers the whole submission for its stage. With `plan_context: split` in `brief.json`, use
`REVIEW <stage> r<k> <changed locations> answers <finding references> [evidence <paths>]` from round 2 of any
stage. Name every changed file and line range since the previous submission. For deletions, name the ranges
in the previous submission and give rev a way to read them. Identify which findings the changes answer by
review file and finding location. Use `answers none` for a change with no previous finding. Give the paths
to updated evidence needed to judge the changes, such as check records or a diff. Rev reads those locations
and the material needed to judge them. For an issue using the earlier workflow, submit the whole stage again
unless its decisions say otherwise.

When the review passes, adopt fixes or record each P2 and P3 you leave or file under `## Review decisions` with
one reason. For `revise`, fix only P1s and send the next round. A round is answered by the next round, never run again
in place of being answered. After r3 without a pass, append both positions, three lines each, to
`decisions-needed.md` and report `BLOCKED <lead> review <stage>`. The PM decides and records it.

## Implementation review

When every unit is merged, take local main with `pm-merge <id> --take-main` before the first `impl` round. For
Studio screen changes, the last `final` must clear `pm-critique check <id>` before the round. If taking main
changed a screen under review, critique it again.

Under the split review order, go straight to [integration tests](integration-tests.md) when the issue has no
product changes. At merge time, `pm-merge` confirms that the issue branch changes only paths under
`tests/integration/` and `issues/` against its merge base with main. The tests review must pass.

Open `REVIEW impl r1 <implementation diff> <fast-check records>` (A review round). Give rev the issue branch's
product and unit-test changes against its merge base with main, and the fast-check records of the units as
merged. Have the owning workers fix findings on their branches, pass their fast checks and merge again. If a fix
changes a screen, clear its critique before sending the next implementation round. When you adopt a finding
that changes a passing submission, send the revised implementation for its next round too. When the resulting
implementation passes, [record state and hand over for reset](state.md) before writing integration tests. If the tests stage was omitted, resume at the whole check.
