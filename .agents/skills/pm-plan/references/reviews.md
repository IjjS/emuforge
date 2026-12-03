# Reviews

## A review round

A rev pane lives for one review round (owner, 2026-11-20). It is independent and receives paths, with no
argument for your decisions. The PM's `pm-brief plan` writes its brief. Every round uses the same brief,
kind, model and effort unless you override them. The [review file header and severity rules](../../pm-rev/references/protocol.md)
apply to each round.

1. Open a rev for it, with the round as its first prompt:
   `pm-pane new <id> rev --brief .pm/issue-<id>/brief-rev.md --text "REVIEW <stage> r<k> <paths>"` (pane
   `i<id>-rev`), then end your turn with `WAITING i<id>-plan review <stage> r<k>`. A `QUEUE` answer:
   `WAITING i<id>-plan room rev`, and the same command again on `EVENT room`.
2. Its `REVIEWED` line arrives as your next prompt. When `.pm/issue-<id>/review-<stage>-r<k>.md` is there, close the
   pane: `pm-pane close i<id>-rev`. When it is missing, send one line with `hc send <full-rev-name> "<one line>"`
   asking the pane to write it, and close it after.
3. For the next round, open a new pane. Use the next
   number to review a changed submission. `pm-merge` requires each stage's files to span r1 to its last round.

When the review passes, adopt fixes or record each P2 and P3 you leave or file under `## Review decisions` with
one reason. For `revise`, fix only P1s and send the next round. A round is answered by the next round, never run again
in place of being answered. After r3 without a pass, append both positions, three lines each, to
`decisions-needed.md` and report `BLOCKED <lead> review <stage>`. The PM decides and records it.

## Implementation review

When every unit is merged, take local main with `pm-merge <id> --take-main` before the first `impl` round. For
Studio screen changes, the last `final` must clear `pm-critique check <id>` before the round. If taking main
changed a screen under review, critique it again.

Open `REVIEW impl r1 <implementation diff> <fast-check records>` (A review round). Give rev the issue branch's
product and unit-test changes against its merge base with main, and the fast-check records of the units as
merged. Have the owning workers fix findings on their branches, pass their fast checks and merge again. If a fix
changes a screen, clear its critique before sending the next implementation round. When you adopt a finding
that changes a passing submission, send the revised implementation for its next round too. When the resulting
implementation passes, [record state and hand over for reset](state.md) before writing integration tests. If the tests stage was omitted, resume at the whole check.
