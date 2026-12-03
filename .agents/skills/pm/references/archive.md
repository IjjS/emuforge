# Archive

Run `.pm/bin/pm-archive <id> --yes` after the issue is merged into local `main` on its own passing record (its
issue branch, which holds its units, on the whole check; for an issue without an issue branch, the branches of its
units, each on its own record) and the final report went to the owner. The script refuses when the issue branch or
a branch of one of the issue's registered worktrees is not an ancestor of `main`. `--force` overrides when the owner says the issue is finished
as it is.

What it does, in order:

1. `pm-cost <id> --write`: records the usage still available from local transcripts in `cost.json`.
2. Closes every pane of the issue (`pm-pane close --issue <id>`).
3. Copies a harness-engineer's `output/report.md` to `.pm/archive/<id>/report-<unit>.md` before removing its
   worktree.
4. Removes the issue's worktrees with their `output/`, the issue branch's included; a merged branch is deleted
   with its worktree.
5. Writes `.pm/archive/<id>.md`: branches, `state.md`, `decisions.md`, the critique score table, one line per
   review round (verdict, P1 count), the cost lines.
6. Moves the keep list to `.pm/archive/<id>/` and deletes `.pm/issue-<id>/`, so an archived issue never shows up
   as open work at session start.

## Keep list

`requirement.md` and its `requirement/` files, `decisions.md`, `test-criteria.md` and its `test-criteria/` files,
`report.md`, `critique-scores.json`, `structure-scores.json`
(an issue scored before issue 478 removed the structure score), `cost.json`, `state.md`, moved to `.pm/archive/<id>/`. Everything else (briefs, `design.md`, mocks, review rounds, drafts) is
deleted; what was built is in the repository, the issue file is under `issues/things-that-now-work/`, and the
reviews are summarized in the archive.

## What the archive is for

`.pm/archive/<id>.md` is the only past an agent reads. A brief may point at one or two related archives for
precedent (decisions taken, scores reached, what was postponed). The files under `.pm/archive/<id>/` are for the
owner and for an order that arrives after archiving.

`.pm/archive/` is local: it is ignored by git and never committed.
