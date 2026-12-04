# Shared harness rules

Read these rules at the start of your role skill, before the brief. The PM gives each issue to its lead and talks to the owner.
A product issue's lead is its `plan`, which opens its workers, crit and each round's rev. With `plan_context: split`
in `brief.json` it also opens an analyst for a probe or survey. An issue already briefed keeps the workflow it
began with. The PM opens and hears the harness-engineer of a harness issue. A pane is an `hc` terminal. Your
brief gives the main checkout (`Root`), issue folder `<Root>/.pm/issue-<id>/` and, for a worker or
harness-engineer, the worktree and unit. Read the
repository references your brief lists fresh from disk. Never re-read a file already in context unless it changed.

## Terminal names and messages

Use the name in your brief for reports, without the project code. For `hc` use the full terminal name,
for example `ef-i740-plan` or `ef-i740-worker-s3`. Read the terminal name from its record when a
part has a suffix. `pm-pane` manages agent terminals and maps the names.
The `pm.*` labels are the registry, including `pm.lead` for the receiver of reports. The caller's terminal
is identified by `HC_TERMINAL_ID` and its labels. Do not open, move, reset or close agent terminals yourself;
the PM does, or a plan does for its own issue as its skill says. Treat unsubmitted text in your input box
as a suggestion from your tool.

## Who decides what

- The module references define the content of each stage. For a pane, decisions and questions go through its
  lead. Only the PM talks to the owner.
- Anything you cannot decide from the requirement, the references and the reference behavior goes as one line
  `<role>: <question> — options: a) … b) … (recommend a)` appended to `.pm/issue-<id>/decisions-needed.md`. Then:
  if your deliverable can be finished either way (wording, naming, a detail that can be swapped later), continue
  with your recommended option marked `(provisional)`. If the answer changes the structure of what you are
  building, stop with `BLOCKED <name> decision-needed <question in ten words>`.
- `decisions.md` is the record: `## Owner decisions` (only the PM writes), `## PM decisions`, `## Plan decisions`
  (only the plan writes), `## Review decisions` (a review's P2 and P3 and a critique's P3 you chose not to adopt, one
  reason each). Never contradict an owner decision.

## Output hygiene

Write each deliverable to the path your brief names, then report one line. Never paste a document into chat.
Batch shell commands. Put long output under `output/logs/` and read the tail or search the file. Never sleep
and poll. Another pane's response arrives as your next prompt. `pm-capture` returns when its work is done.
Only crit and rev read a contact sheet, once per
round. Produce captures with `pm-capture`; never read the same image twice.

Use `<Root>/.pm/bin/pm-check <worktree>` for checks and `pm-capture` for captures. Their records are evidence.
For a direct test while developing, use [local test slots](#local-test-slots). A check requested by a pane runs
as an `hc` child terminal named `ef-i<issue>-check-<unit|issue>`. End the turn with `WAITING <name> run <what>` while the child runs. Its exit
arrives as an `hc` prompt. Read its output with `hc read <check-terminal> --lines N` and the record in the
worktree's `output/checks/`. A `WAIT <n>s: …` answer ran nothing: report `WAITING <name> check <worktree>`.
On `EVENT room <name> check <worktree>`, run the same command again.

- For a unit of an issue that has an issue branch, `pm-check` is the fast check: it runs what the unit's own paths
  against the issue branch call for and leaves `integration` to the issue branch (the step is recorded
  `deferred`). Its Studio unit step gives Vitest `related` the changed source paths and the test inputs that
  read files directly. The test inputs are found from filesystem module specifiers in Studio source and
  `import.meta.glob` in a test or its shared support. Shared setup, paths outside the supported Studio source
  paths, deleted paths, or an unreadable selection call for the whole suite. The record names the selection
  and its base. A check that can take a branch into `main` runs the whole Studio suite whenever it calls
  for Studio. The integration checks run once, in the whole check on the issue branch.
- Single integration checks run with `<Root>/.pm/bin/pm-check <worktree> --checks <id>…`, on any checkout. Their
  record is `output/checks/checks.json`, their log `output/logs/checks-integration.log`; it is never a gate.
- All text you write into the repository is English.
- Every value a check observes comes from real state: the emulator's or the engine's own. Do not make a check
  pass with a canned, hardcoded or echoed result.

## Files and places

| what | where |
|---|---|
| stage documents, reviews, decisions, scores | `<Root>/.pm/issue-<id>/` (text only, never images) |
| analyst request and answers | `<Root>/.pm/issue-<id>/` (`analyst-request.md` and the answer path named in the request) |
| state, questions | see [State and resuming](#state-and-resuming); questions go to `.pm/issue-<id>/decisions-needed.md` (append only) |
| logs, check records, captures | your worktree's `output/` (ignored): `logs/`, `checks/`, `captures/<phase>/` |
| the running check | your worktree's `output/checks/running.json` while `pm-check` runs (what `pm-check --stop` ends) |
| ports | your worktree's `output/ports.json`: `studio`, `engine`, `emulator`. Use only these; never 9297 or another unit's |
| a mock, when the plan asks for one | `.pm/issue-<id>/mocks/` |
| critique snapshots | written by the impeccable skill under the worktree's `studio/.impeccable/critique/`; recorded with `pm-critique record` |

Nothing goes to `/tmp` or the `.pm/` root. No pane writes to GitHub, pushes, rebases or touches `main`.

## State and resuming

Append a numbered entry with `<Root>/.pm/bin/pm-state write <issue> <role> [<unit>]`. The file holds a
`## <n> · <time> · <stage>` heading, then `Now:` and `Next:` and any supporting lines. Supply
`Stage: <stage>` followed by `Now:` and `Next:` on stdin.
Record what is done, what is next, open P1s and file paths. Keep older entries. Use
`pm-state last <issue> <role> [<unit>]` for the newest entry, and `pm-state show <issue> <role> [<unit>] <n>`
when you need a specific older entry.

A worker or harness-engineer records state in its worktree's `output/state.md`. A plan, rev, crit or analyst
records it in `<Root>/.pm/issue-<id>/state-<role>.md`; the PM uses `<Root>/.pm/issue-<id>/state.md`. A rev records state
only when a round in progress must resume. A pane's lead handles resets through `pm-pane reset` after confirming
an entry records the next action. The reset replaces the terminal under its same name and labels.
On resuming, read your role skill, brief and only your newest state entry. Continue from it and keep finished work.

## Emulator

Start your own emulator on your worktree's `emulator` port and stop it when you are done; never use another
unit's. Sign only with the keys under `~/.aws/emulator/<your port>/`. Never set `AWS_PROFILE`. Follow the loopback, credential
and TLS rules in [AGENTS.md](../../../../AGENTS.md#safety).

No pane builds or tags the name `aws-emulator`: it is the machine's image, which only the `pm`'s
`pm-emulator-image refresh` moves. A unit that changes `infra/aws-emulator/` is checked on the image its own check
run builds from its worktree, whatever package that build installs. A check run that stops with
`the emulator built for this run is …` is reported as `BLOCKED <name> depends emulator image`, never worked around:
you do not run the refresh, build or tag the image, or change the check.

A stopped emulator leaves its folder `~/.aws/emulator/<port>/`, and the next worktree on that port finds it. Once
you have stopped an emulator you started and removed its container, remove its folder with
`<Root>/.pm/bin/pm-emulator-dir rm --worktree <your worktree>` for your worktree's port, or
`<Root>/.pm/bin/pm-emulator-dir rm --port <port>` for a port outside a worktree (a plan's probe, a crit's capture).
It refuses while anything uses the port and never reads the files. Never `rm` or `rmdir` the folder by hand.

The emulator of an integration run is the run's, not yours. When the run ends, or `pm-check --stop` ends it,
`pm-check` removes what the run left (its containers, volumes, images, and its folder through `pm-emulator-dir`), and
the next `pm-check` of your worktree removes what an earlier stopped run left; you remove none of it by hand. A line
`integration: leftovers of run <id> kept: …` or `… not swept: …` says what is still there and why.

## Machine

The limits are 22.5 GB used memory and 256 MB free swap when swap exists. Terminal counts apply
only to this project, `pm.project=emuforge`. CPU percentage is informational.
Before `cargo build`, Playwright, a dev server or an emulator, run `<Root>/.pm/bin/pm-mem --wait`. Nominal and
fair thermal states have room. The command waits up to five minutes at serious or critical and fails at once on
memory or swap. Report `BLOCKED <name> memory` for memory or swap, and `BLOCKED <name> thermal` if still too hot.
`pm-check` handles admission itself. It may answer `WAIT` before starting or wait inside a running check at
the affected step. Never start a second one of your own. No long-running dev servers: web checks use the built
app served by `pm-capture --serve` or on your own port. Headless Playwright only.

### Local test slots

The main checkout's harness shares three Vitest slots and one integration suite slot across worktrees. Ask your
lead or the PM before running a suite directly. From your Studio directory, reserve a named ticket, run the usual
command, and return the ticket after the command and its children have stopped:

```sh
pm_test=/absolute/path/to/main-checkout/.pm/bin/pm-test
if "$pm_test" acquire vitest i83-worker-s1-unit; then
  bun run test:unit
  "$pm_test" release i83-worker-s1-unit
fi
```

Start the test only after `acquire` succeeds. A manual ticket stays held until returned, including when a
terminal closes. `pm-test list` shows held tickets. For automatic release, reserve for the original command alone:

```sh
"$pm_test" run vitest -- bun run test:unit path/to/example.test.ts
```

For an authorized direct integration suite, use `pm-test run integration -- ./run` from your
`tests/integration` directory with your assigned ports. Use `pm-check` for recorded integration checks.
`pm-test` returns 75 if it could not reserve room. Apply the same task ownership and stop rules below.

Other worktrees run the same tools as you at the same time. Stop only what is yours:

- your `pm-check` run: `<Root>/.pm/bin/pm-check <your worktree> --stop`, and nothing else;
- anything else you started: by the PID you got when you started it, or by your own port from
  `output/ports.json` (`lsof -ti tcp:<port>`).

Never `pkill`, `killall` or `kill` by a program's name or by a pattern (`cargo`, `bun`, `node`, `vitest`,
`playwright`, `pm-check`, `chromium`, `docker`): that ends other worktrees' work too. Never stop a container you
did not start. A process you cannot tie to your worktree is not yours; leave it and, if it is in your way,
`BLOCKED <name> depends <what>`.

A run of your own (a test runner, a build, a server) is started with the agent tool's own background mode, never
detached inside a foreground call (`&`, `( … &)`, `nohup`, `setsid`), and it is stopped whole, by what started it:
the agent tool's own stop for a background task (`TaskStop` in Claude Code), `pm-check --stop` for a check. Killing
one of its processes, as a runner's main process, leaves its workers running with no parent. A process of a
worktree whose parent is a reaper (PID 1) is therefore abandoned, and the harness may stop it: `pm-pane reset` and
`close` and `pm-worktree rm` do, and when the `pm` prompts you with the PIDs of such processes, stop each by its PID.
A pane never runs the `pm`'s own scripts: `pm-watchd`, `pm-pane`, `pm-merge`, `pm-worktree`, `pm-archive`,
`pm-brief`, `pm-tokens`, except as the [plan skill](../../pm-plan/SKILL.md) allows for its own issue.

## Reporting lines

Every turn you take ends with exactly one typed line of the table below. Report it through the file channel, then
print the same line as the last line of your reply and stop:

```
<Root>/.pm/bin/pm-report "UNIT READY <name> <branch>"
```

`pm-report` records the line in `.pm/run/reports.jsonl` and delivers reports to the lead named by `pm.lead`.
When an `hc` turn ends without a matching report, `pm-watchd` sends `EVENT silent <name>` to your lead.
Use `WAITING` when you stop on purpose.

| line | you end your turn with it when | handling |
|---|---|---|
| `STAGE READY <name> …` | crit: the scores are recorded; harness-engineer: `output/plan.md` is written; plan: a [reset point](../../pm-plan/references/state.md) was reached | delivered to your lead |
| `UNIT READY <name> <branch> …` | worker: `pm-check` (the fast check) passed on the branch's head; harness-engineer: `pm-check` passed and `output/report.md` is written | delivered to your lead |
| `ISSUE READY <name> <branch> report=<path> [filed #<n> …]` | plan: the issue is whole on its collecting branch ([Close](../../pm-plan/references/close.md)) | delivered to the `pm` |
| `ANALYSIS READY <name> <answer-path>` | analyst: the answer to the request is written | delivered to its plan |
| `DONE <name> <one line>` | an order your lead sent after your ready line finished (what changed, committed) | delivered to your lead |
| `BLOCKED <name> <reason>` | you cannot continue without your lead: `decision-needed <q>` \| `memory` \| `thermal` \| `depends <unit> <what>` \| `review <stage>` (3 rounds failed) \| `check <id>` | delivered to your lead; `memory`, `thermal` and `depends emulator image` to the `pm` |
| `WAITING <name> <what>` | you stop on purpose and something else will prompt you: `check <worktree>` (a `WAIT` answer, until `EVENT room`), `room <role>` (a `QUEUE` answer, until `EVENT room`), `unit <unit>` (a plan, until that worker's line), `review <stage> r<k>` (a plan, until rev's `REVIEWED`), `analysis <request>` (a plan, until `ANALYSIS READY`), `run <what>` (a run of your own in the background that prompts you when it ends) | logged only |
| `REVIEWED <stage> r<k> verdict=<pass\|revise> p1=<n> p2=<n> p3=<n> <review-file>` | rev only: sent to the lead with `hc send`, and `pm-report --from <rev-name>` for the log | logged only (the lead has it from rev) |
| no typed line | never on purpose | `EVENT silent <name>` to your lead |

A delivered line goes to its lead: a worker's, rev's, crit's and analyst's to their plan, a plan's and a
harness-engineer's to the PM. `BLOCKED … memory`, `thermal` and `depends emulator image` go to the PM from every pane,
since the PM hears the machine. What your lead does with a delivered line, and with `EVENT silent`, is in its own
events table: the `pm`'s in the PM skill (Events), a plan's in its [events reference](../../pm-plan/references/events.md). Progress is never reported. Report faithfully: a failed or skipped check is stated with its log path.

## Model and kind

Whatever you were started as: Opus unless the owner names another model for the session, at the effort `pm-pane`
gave you (`--effort`, else your role's: `high`, a worker `medium`). These rules and the reporting lines are the same for every agent kind.
