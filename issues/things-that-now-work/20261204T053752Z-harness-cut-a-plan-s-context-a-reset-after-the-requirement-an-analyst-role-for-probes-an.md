Issue-Id: 751
Issue-Severity: HIGH
Issue-Module: harness
Issue-Kind: feature
Issue-Source: owner
Issue-Key: harness|plan-context|reset-after-requirement-analyst-role-narrow-rereview
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 3fd9ce2ee4037283eb8741966a5eb6881fc29da8

# Cut a plan's context: a reset after the requirement, an analyst role for probes and surveys, tests written service by service, and re-reviews of the corrections only

> Identified against commit `3fd9ce2ee4037283eb8741966a5eb6881fc29da8`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The owner's decisions of 2026-12-04, after the pm measured that day's token use. Of an estimated $188 of Claude
panes, `plan` panes took 67%, `rev` 24%, the `pm` 9%, and most of it was cache reading: a call reads the whole
context again, so the cost is the number of calls times the context they are made in.

What was measured, per stretch between two resets of a plan (14 plan sessions of issues 74, 76, 680, 741, 749, 750):

- From the start to the plan-set reset a feature issue's plan averaged 229,000 to 240,000 tokens a call and reached
  about 365,000; the two bug issues 120,000 and 146,000. After that reset (build to implementation review) the same
  plans averaged 93,000 to 110,000.
- What filled the first stretch was shell output, 300,000 to 610,000 characters of it against 130,000 to 340,000 of
  files read: the emulator probes and the surveys of code, kept through design, criteria, breakdown and every
  review round although the requirement already holds what they found.
- Issue 741, whose plan writes the integration tests of five services itself, held 241,000 a call through 127 calls
  of its tests stretch, and read back whole four saved outputs of about 37,000 characters each.
- `rev` ran 30 sessions; each round is a new pane that reads the whole set again (issue 680's plan set took five).

Four changes, each the owner's:

1. A fourth fixed reset point of a plan, after the requirement passes its review and before the design, criteria
   and breakdown are begun, with what the state entry must hold there.
2. A seventh role, `analyst`: a pane a plan opens for one request, which runs the probes against the emulator and
   the surveys of code and returns only what the plan asked for. The plan writes a request that names exactly the
   facts it needs and the form of the answer; the analyst writes an answer file of those facts, each with where it
   was read (a log's path and line, a file and line), and keeps the raw output in files the plan does not read
   whole. An analyst decides nothing, edits no product code, test or stage document, and files no issue. It needs
   its role skill, its brief template, its place in `pm-pane` and `pm-brief`, its row among the roles of
   `AGENTS.md` (which today says "Six roles, no more"), and the plan's guide for when and how to ask. It runs as any
   pane does on the kind and model the owner names (it may be a Codex pane, so it is a pane and not a sub-agent of
   the plan); the pm's recommendation for a Claude analyst is Sonnet 5.5 at `high`.
3. A plan that writes integration tests writes them service by service and is reset between two services, each
   service's work committed and its state entry written first.
4. From the second round of any review stage, the `REVIEW` line names the lines and files changed since the round
   before and the findings they answer; `rev` reads those and what it must open to judge them, and looks for no
   finding elsewhere. Round 1 of a stage is whole as today.

## Evidence

- `pm-tokens` of 2026-12-04 (today $188.03) and the pm's sums over that day's transcripts by role and by stretch,
  reported to the owner in chat; the figures above.
- `.agents/skills/pm-plan/references/state.md`: three reset points (`plan-set`, `impl`, `tests`).
- `.pm/issue-680/decisions.md`, Review decisions: five rounds of the plan set, the fifth limited to the corrections
  by the pm's decision. `.pm/issue-<id>/decisions.md` of issues 74, 76, 680, 741, 749, 750, first PM decisions entry:
  change 4 as applied by hand that day.

## Steps to Reproduce

1. Read a plan's guides: no reset between the requirement and the plan set; probes and surveys are the plan's own
   shell work; the tests stage is one stretch; every review round reads the whole set.

## Expected

- The plan's guides, the pm's events table and the scripts that know the reset points hold four; a plan reports
  `STAGE READY … reset requirement` only after its state entry names the next action.
- `pm-pane new <id> analyst`, `pm-brief analyst <id>` and the role skill exist; a plan opens, hears and closes its
  analyst as it does a rev; the analyst's report line and its routing are in the shared rules.
- The plan's guides say what goes to an analyst and what the request must name; the tests guide says service by
  service with a reset between; the reviews guide and rev's protocol say what a round after the first reads.
- Issues already briefed keep the workflow they began with.

## Out of scope

- A pane's starting context (built-in tools, skills, memory, connectors): looked at and left as it is (owner,
  2026-12-04).
- The models of the other roles. Any change to product code or checks.
