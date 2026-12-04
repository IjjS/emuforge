# Events that reach you

The events of your issue's panes come to you as prompts starting with `EVENT`. Your own lines, a dialog in one of
your panes (`EVENT blocked`), a pane's `BLOCKED … memory`, `thermal` or `depends emulator image`, and the machine's
events go to the `pm`.

| line | you do |
|---|---|
| `EVENT ready <worker> UNIT READY <branch>` | [Build](build.md), step 3 |
| `EVENT ready <pane> DONE <what>` | an order you sent finished: append it with `pm-state write <id> plan` |
| `EVENT ready <pane> STAGE READY …` | `crit` recorded its scores: read the review file's header, go on |
| `EVENT ready <analyst> ANALYSIS READY <analyst> <answer-path>` | for `plan_context: split`, read the answer and close the pane as in [Analyst requests](analyst.md). Already-briefed issues keep the workflow they began with |
| `EVENT ready <pane> BLOCKED decision-needed …` | decide from `decisions.md` and the references, record it under `## Plan decisions` and answer the pane in one line; a question only the owner can answer goes to the `pm` as your own `BLOCKED i<id>-plan decision-needed …` |
| `EVENT ready <pane> BLOCKED depends <unit> <what>` | answer in one line, or tell the pane to wait for the parent's `UNIT READY` |
| `EVENT ready <pane> BLOCKED check <id>` | a worker believes a confirmed check is wrong: a wrong criteria line is changed only on the `pm`'s decision, so stop with `BLOCKED i<id>-plan check <id>`; an integration test of yours that does not do what its criteria line says you fix yourself, and record why under `## Plan decisions` |
| `EVENT ready <pane> BLOCKED review <stage>` | three rounds failed: stop with `BLOCKED i<id>-plan review <stage>` |
| `EVENT silent <pane>` | its turn ended with no reported line: `hc read <full-terminal-name> --lines 80` and the newest entry via `pm-state last`; stopped mid-work, prompt it in one line to go on; finished or waiting, prompt it to end its turn with its typed line ([Reporting lines](../../pm/references/shared.md#reporting-lines)); silent twice in a row with no progress, `pm-pane reset <pane>` |
| `EVENT stale <pane>` | `hc read <full-terminal-name> --lines 80`; if it loops, `pm-pane reset <pane>` |
| `EVENT gone <pane>` | reopen it with the same brief and newest state entry; a rev, with the same round; an analyst, with the same request |
| `EVENT check still <worktree> <step> <n>m` | read the end of `<worktree>/output/logs/check-<step>.log`; a step that still writes is left alone; a hung one: `pm-check <worktree> --stop` and tell its pane in one line |
| `EVENT room <you> pane <role> <side>` | run the `pm-pane new` that was answered `QUEUE` again |
| `EVENT room <you> check <worktree>` | run the `pm-check` that was answered `WAIT` again |

`REVIEWED` lines come straight from `rev` as your next prompt ([A review round](reviews.md#a-review-round)). The copies of `WAITING` and `REVIEWED` written by `pm-report` are logged only. Talk to your panes with
`hc send <full-terminal-name> "<one line>"`.

`EVENT orphans` is the machine's and goes to the `pm`, which prompts the pane or sweeps. Your `pm-pane reset` and
`close` sweep the pane's worktree and print one line: what they stopped, and after `left running:` what they left
because a running check of that worktree started it or a live crit of your issue serves the critique with it.
