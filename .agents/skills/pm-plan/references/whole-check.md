# Whole check

An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.

After the required reviews pass, finish any adopted fixes. If the issue file is still open, run
`pm-issue close <id> --checks "<ids>" --in emuforge-<id>` with the checks that cover the fix and commit the
move on `feat/<id>`. This applies to an issue with or without units. Run `pm-check emuforge-<id>` after
all issue-file commits. The resulting
`output/checks/last.json` must pass on the branch's final head. The focused records show what the named IDs did
on their submitted integration changes. In the whole
check the integration step of the issue branch runs every check of no service and the checks of the
services its paths touch, every service's when a shared path changed; the `services` line of `pm-scope` and
`pm-check` names them, and `pm-merge` refuses a record that ran fewer.

When a focused run or the whole check fails, determine its cause before acting (owner, 2026-11-19):

1. A fault of product code: a failed check goes to the unit that owns what failed, by the files listed in `breakdown.md`. It fixes it
   on its branch, merges `feat/<id>` into its own when `pm-merge` asks, passes its fast check, and is merged again.
   When the fix changed a screen, that screen alone is critiqued once more (`SCORE final <its routes>`), and a P0,
   P1 or P2 it finds is fixed the same way. Renew the `impl` review if its reviewed changes moved, then resume the
   interrupted stage.
2. A fault of your own integration test: fix it on `feat/<id>`, rerun the affected IDs, and send the tests for
   review. When the whole check found the fault, run it again after the tests review passes.
3. A criteria line that is wrong: stop with `BLOCKED i<id>-plan check <id>`; the `pm` decides.
4. A failure that looks intermittent: there is no second run (issue 569), so a step that fails has failed; tell
   its cause apart as here, and file one that is no unit's as its own issue ([Close](close.md#what-becomes-its-own-issue)).
5. The environment, as the emulator's image: stop with `BLOCKED i<id>-plan depends <what>` (`depends emulator image`
   for the image) to the `pm`.
6. A fault of `main` outside the issue: file it as its own issue first ([Close](close.md#what-becomes-its-own-issue)), then take `main`
   (`pm-merge <id> --take-main`) once its fix is there, renew any review whose submitted changes moved, and resume
   the interrupted stage.

Append the cause of a failed run with `pm-state write <id> plan` before retrying. Renew a review using its
[next round and applicable scope](reviews.md#a-review-round). If the stage has used three rounds, stop with
`BLOCKED i<id>-plan review <stage>`. When the whole check passes, proceed to [Close](close.md).
