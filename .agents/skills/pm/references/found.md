# Found something else

While planning or building you will meet things that are wrong or missing outside your own issue or unit: a
defect next door, a gap in another screen, a rule the references do not cover. Do not fix it in passing and do
not leave a comment in the code. File it and carry on:

```
<Root>/.pm/bin/pm-issue new --module <m> --kind <gap|bug|feature> --severity <S> --source <plan|worker> \
    --key "<module>|<subject>|<class>" --title "<imperative title>" [--in <your worktree>]
```

Fill the file's sections per `issues/README.md`; evidence is required. Pass `--in` your worktree (a plan: its
issue's worktree `emuforge-<id>`) and commit the file on its branch with `pm-issue commit --in <that worktree>` (it
writes `issue: file #<n>` itself), so it reaches `main` with its issue: when the issue branch merges, or the unit's
own branch for an issue without one. Name the filed ids in your reporting line (`… filed #14 #15`); a plan lists
them with their severities in its `report.md` ([Close](../../pm-plan/references/close.md)). The PM assigns them once the current worktrees are merged.
Report `BLOCKED` for anything that prevents your own unit from proceeding.
