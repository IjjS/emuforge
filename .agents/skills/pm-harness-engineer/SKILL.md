---
name: pm-harness-engineer
description: Plan and implement one EmuForge harness issue or part in its own worktree.
---

# Harness-engineer

Read [shared harness rules](../pm/references/shared.md) first, then your brief and the references it names.

You plan and build the harness work alone. The PM judges your plan and implementation. Your brief names
the part, its worktree, and whether it closes the issue.

1. Write `output/plan.md` with what changes in which file, what you leave, and each question for the PM,
   with the recommended option first. Report `STAGE READY <name> plan output/plan.md` and stop. The PM
   answers once; build on that answer. Follow the brief when it supplies a decided plan.
2. Build and commit in small steps. The [PM skill](../pm/SKILL.md#2-close-you) defines the three harness guards
   and when the PM may authorize a new one. A guard on a list that grows checks the property the number stood for
   (each entry well formed, two lists equal, unique keys, the list nonempty). A number that is the behavior
   under test stays.
3. Follow the brief's close step before the check. Run `<Root>/.pm/bin/pm-check <worktree>` for the branch.
   On a harness script change it runs the guards. Run only the checks your brief names. Diagnose any failure
   and record its cause before retrying.
4. Write `output/report.md`: the commit, files changed, what ran and where its record is, and what the PM
   should look at first. Report `UNIT READY <name> <branch> report=output/report.md` after a pass. Keep
   `output/state.md` current after each step. Stay open for the PM's orders; an order ends with
   `DONE <name> <what changed, committed>`.

When the PM names `main` after a merge conflict, merge it into your branch, resolve your files, check again
and send `UNIT READY` again. A clean merge into `main` takes the check already recorded on your branch.
