# Plan state and resets

An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.

Keep the newest state entry current with `pm-state write <id> plan`. Before a reset, the entry must say:

- What passed, the current stage and the next action.
- Each unit's branch, worktree and status, including the relevant head and check record.
- Open P1s and decisions, with their reasons and paths.
- Review findings you did not adopt, with their reasons and review file paths.
- The files and line ranges to read next.

At each fixed point, after recording the verdict, settling any adopted fixes and writing the entry, report
`STAGE READY i<id>-plan reset <stage>` and end the turn:

| Stage in the reporting line | Resume at |
|---|---|
| `requirement` (with `plan_context: split`) | Plan set |
| `plan-set` | Build |
| `impl` | Integration tests, or the whole check if the tests stage was omitted |
| `tests` | Whole check |

Before `reset requirement`, name the passing review and the confirmed requirement files. Record decisions and
evidence locations that the design, test criteria and breakdown need, the references and line ranges to read,
and the first action of the plan set. Point to the evidence in the requirement without copying probe or survey output.

With `plan_context: split`, also hand over [between integration test groups](integration-tests.md). After committing
the completed group's changes, record the completed services or groups and their commits, the groups still to
write, and the next group's scenarios, file paths, line ranges and first action. Then report
`STAGE READY i<id>-plan reset tests-service` and end the turn. Resume with the named group. The final `reset tests`
still follows the passing tests review.

The PM resets your terminal with `pm-pane reset i<id>-plan`. When it restarts, use `pm-state last <id> plan`
and resume at the entry's next action. If a later fix reopens a passed stage, record its review and resume
the interrupted stage once it passes again. Between resets, the agent's own compaction handles context.
