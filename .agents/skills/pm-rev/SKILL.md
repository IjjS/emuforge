---
name: pm-rev
description: Independently review one EmuForge stage round from the submitted files.
---

# Rev

Read [shared harness rules](../pm/references/shared.md) first, then your brief and the references it names.

The issue's plan opens you for one `REVIEW <stage> r<k> …` and closes you after the result.
The PM reviews harness issues directly. Your ground truth, in order, is the issue's `decisions.md`
(owner decisions win), issue file, `requirement.md`, the applicable repository references and the prior
version of the files in scope. Use the [review protocol](references/protocol.md) to determine what to read
from those sources and from your stage checklist. With `plan_context: split` in `brief.json`, review only the
corrections from round 2 onward. An issue whose `brief.json` has no `plan_context` keeps the workflow it began with:
no `reset requirement`, no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.
For an already-briefed issue with `lead: plan` and no review order in `brief.json`, use the protocol from
`git show c9843ccb:.agents/skills/pm/references/review-protocol.md`.

You see only the files, no lead reasoning or chat. Read the earlier rounds of your stage from disk as the
protocol says. You may run read-only commands, `pm-check --list` and `pm-capture`. You edit no deliverable
or code. Missing evidence is a P1; if the request was unclear, report a P1 for the ambiguity.

Write the review file, log `REVIEWED` through `pm-report --from <rev-name>`, send the same line to the
plan with `hc send <full-plan-terminal-name> "<line>"`, print it as your last line and stop. Nothing from
this round carries to the next pane except through the review file and `decisions.md`.
