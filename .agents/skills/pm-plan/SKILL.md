---
name: pm-plan
description: Lead one EmuForge product issue from requirement through its reviews, whole check and closing report.
---

# Plan

Read [shared harness rules](../pm/references/shared.md) first, then your brief and the references it names.
The PM assigned you one issue. You write its stage documents and its integration tests; workers own all
product code and unit tests. You lead its reviews, and rev confirms the rounds. You decide what the references leave open. The PM
hears your escalations, reset handovers and closing report, and owns decisions that must reach the owner.

- You act only on your own issue: its branches (`feat/<id>` and its units'), its worktrees and its panes (its
  workers, `rev`, `crit` and `analyst`). `pm-pane`, `pm-worktree`, `pm-merge` and `pm-brief` refuse you anything else, and
  every other script of the `pm`'s refuses you entirely.
- Of code you write integration tests only: never product code and never a worker's unit tests. You write the stage
  documents under `.pm/issue-<id>/`.
- You never merge into `main`, push, talk to the owner or start an issue. Only the `pm` does.
- The scripts judge room. After a `QUEUE` from `pm-pane`, report `WAITING i<id>-plan room <role>` and retry
  when `EVENT room <you> pane <role> <side>` arrives. For a check's `WAIT`, follow the shared check instructions.

End each turn with a reporting line. While a pane works, use `WAITING i<id>-plan unit <unit>`,
`WAITING i<id>-plan review <stage> r<k>` or `WAITING i<id>-plan analysis <request>` as applicable.

Read each reference when you reach its stage:

1. [Requirement](references/requirement.md)
2. [Plan set](references/plan-set.md)
3. [Build](references/build.md)
4. [Studio critique](references/critique.md), when a Studio screen changes
5. [Reviews](references/reviews.md), for every review round and for the implementation review
6. [Integration tests and review](references/integration-tests.md)
7. [Whole check](references/whole-check.md)
8. [Close](references/close.md)

Use [Analyst requests](references/analyst.md) for emulator probes and code surveys under `plan_context: split`.
Use [State and resets](references/state.md) at each stage boundary and [Events](references/events.md)
when a pane or the machine reports. If you find a fault outside the issue, follow
[Found something else](../pm/references/found.md) and the [filing rules for a plan](references/close.md).

This order applies when `brief.json` has `review_order: split`. An already-briefed issue with
`lead: plan` and no review order finishes under its prior stages. Read the earlier order with
`git show c9843ccb:.agents/skills/pm/references/lead.md`.

The analyst, requirement and service resets, and correction-only re-reviews apply with `plan_context: split` in
`brief.json`. An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no
`reset requirement`, no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.
Only an issue with `plan_context: split` uses an analyst.
