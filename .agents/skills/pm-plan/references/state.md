# Plan state and resets

Keep the newest state entry current with `pm-state write <id> plan`. Before a reset, the entry must say:

- What passed, the current stage and the next action.
- Each unit's branch, worktree and status, including the relevant head and check record.
- Open P1s and decisions, with their reasons and paths.
- Review findings you did not adopt, with their reasons and review file paths.
- The files and line ranges to read next.

At each of these points, after recording the verdict, settling any adopted fixes and writing the
entry, report `STAGE READY i<id>-plan reset <stage>` and end the turn:

| Stage in the reporting line | Resume at |
|---|---|
| `plan-set` | Build |
| `impl` | Integration tests, or the whole check if the tests stage was omitted |
| `tests` | Whole check |

The PM resets your terminal with `pm-pane reset i<id>-plan`. When it restarts, use `pm-state last <id> plan`
and resume at the entry's next action. If a later fix reopens a passed stage, record its review and resume
the interrupted stage once it passes again. Between the three reset points, the agent's own compaction
handles context.
