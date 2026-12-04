# Build

1. Use the issue's own worktree if you created it for an [analyst request](analyst.md). Otherwise run
   `pm-worktree new <id>` for the collecting branch `feat/<id>` and worktree `emuforge-<id>`, even for an issue
   of one unit. Already-briefed issues keep the workflow they began with.
2. Per unit: `pm-worktree new <id> <unit> [--base <unit branch>]`, then
   `pm-brief worker <id> <unit> --summary "<summary>" --owned "<owned files>" --inputs "<unit paths and shared inputs>" --scenarios "test-criteria/<unit>.md" [--close "<ids>"]`.
   Include `breakdown/<unit>.md`, `decisions.md`, and the unit's requirement and design paths (or the short
   shared files) in `--inputs`. Use `--close` for the unit that closes the issue, then
   `pm-pane new <id> worker --unit <unit> --cwd <its worktree> --brief .pm/issue-<id>/brief-<unit>.md`. You may
   pass `--effort low|medium|high|xhigh|max` to any pane you open, as the model goes; without it a worker runs at
   `medium`, `rev` and `crit` at `high`, and a pane opened again under its name (a rev for each round) with the
   kind, model and effort it had.
3. On a worker's `UNIT READY`: `pm-merge <id> <unit>` merges its branch into `feat/<id>` on its fast check. A unit
   is merged as many times as it is fixed.
4. After a merge, tell only a pane whose branch was cut from `feat/<id>` and that needs what it gained:
   `hc send <full-terminal-name> "feat/<id> is at <sha>; merge it into your branch"`. Telling every pane makes each
   check again for nothing.
