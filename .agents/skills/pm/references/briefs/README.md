# Brief placeholders

`.pm/bin/pm-brief` fills a template and writes `.pm/issue-<id>/brief-<role or unit>.md`; the `pm` (and a plan, for
its own issue's workers, rev, crit and analyst) never fills one by hand. Nothing else is added or removed. The table says where each value comes from; `pm-brief` looks up
everything it can and fails when a placeholder would be left unfilled.

The analyst brief uses the issue header values and points to `analyst-request.md`, written by the plan. It is
available for `plan_context: split` issues. Already-briefed issues keep the workflow they began with.

| placeholder | value |
|---|---|
| `{{root}}` | absolute path of the main checkout |
| `{{issue}}`, `{{title}}` | `Issue-Id` and the issue file's title |
| `{{issue_file}}` | path of the issue file under `issues/` |
| `{{module}}`, `{{kind}}` | `Issue-Module` and `Issue-Kind` |
| `{{unit}}`, `{{unit_summary}}`, `{{owned_files}}` | from the unit’s file listed by `breakdown.md`; a worker's unit is `e<n>` or `s<n>`, a harness-engineer's any unit name |
| `{{worktree}}`, `{{branch}}`, `{{base}}` | from `pm-worktree new` output; `{{base}}` is the unit's registered base: the issue branch `feat/<id>` for a unit cut from it, the parent unit's branch when stacked, else `main` |
| `{{conventions}}` | `e` unit: `engine/AGENTS.md, engine/references/security-review.md, relay-fidelity.md`. `s` unit: `studio/AGENTS.md`; the plan adds with `--conventions` the reference of the unit's layer: `studio/references/aws-area.md` for files under `providers/aws/area/`, `own-layer.md` (and `languages.md` for a text) for Studio's own layer |
| `{{inputs}}` | the paths passed by the plan in `--inputs`: decisions and the files of this unit from every split document, plus short shared stage documents |
| `{{scenarios}}` | worker: the path of the unit-test scenarios that are the unit’s end condition (`--scenarios "test-criteria/<unit>.md"`) |
| `{{part}}` | harness-engineer: what this pane plans and builds (`--part`) |
| `{{close_step}}` | the unit that closes the issue: `Run {{root}}/.pm/bin/pm-issue close {{issue}} --checks "<ids>" --in {{worktree}} and commit the move with your last commit.` with the check ids filled in (`--close`); else a line saying the unit does not close the issue. A harness-engineer's part closes its issue unless `pm-brief harness-engineer` is given `--not-last`: `Run {{root}}/.pm/bin/pm-issue close {{issue}} --in {{worktree}}`, with `--checks "harness.guards"` only when a kept guard shows the fix, before its `pm-check`, so the move is in the checked commit; `pm-merge` refuses the part while the issue's file is open on its branch |
| `{{plan_refs}}` | plan: `AGENTS.md, issues/README.md, tests/integration/AGENTS.md` plus the module's `AGENTS.md` and every file in its `references/` |
| `{{design_step}}` | plan. engine side: `` `design.md` per engine/references/workflow.md stage 2, with the security review rows for everything the change touches. Written with `test-criteria.md` and `breakdown.md` and sent with them as one set: REVIEW plan-set r1.`` studio: `` `design.md` per studio/references/workflow.md stage 2: per task, its flow through the screens and the API call behind each action, the console captures read for its UX, and what is shared. Written with `test-criteria.md` and `breakdown.md` and sent with them as one set: REVIEW plan-set r1.`` |
| `{{refs}}` | rev: `AGENTS.md, issues/README.md` plus the module's `AGENTS.md` and every file in its `references/`, plus `tests/integration/AGENTS.md` |
| `{{precedents}}` | zero to two related archives: `, .pm/archive/<m>.md (precedent)`; else empty |
| `{{targets}}`, `{{capture_wt}}` | crit: the routes to capture, and the worktree that holds every studio unit of the issue |
