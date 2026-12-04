# Review protocol

An issue whose `brief.json` has no `plan_context` keeps the workflow it began with: no `reset requirement`,
no `reset tests-service`, and whole re-review rounds, unless its `decisions.md` says otherwise.

- The first prompt names the stage, round and submission. In round 1 and whole re-review rounds, consult the
  checklist for the assigned stage. `requirement` reads the requirement; `plan-set` reads its indexes and
  every file they list in one round; `impl` uses the units' fast checks; `tests` uses the focused check record.
- With `plan_context: split` in `brief.json`, from round 2 of any stage, `REVIEW` gives changed files and line
  ranges since the previous submission, the findings they answer and any needed evidence paths. Read the
  named changes, the cited findings and only the context and evidence needed to judge the corrections against
  the stage checklist. Check the previous round's open P1s, using earlier findings only when needed to trace
  a correction. An unanswered P1 is a P1 again. Raise new findings only when the submitted changes cause them.
- For whole re-review rounds, read `review-<stage>-r1.md` through `review-<stage>-r<k-1>.md`. Check that each
  earlier P1 was answered. An unanswered one is a P1 again. In any review, a recorded P2 or P3 under
  `## Review decisions` is closed for this issue.
- You write `.pm/issue-<id>/review-<stage>-r<k>.md` and report
  `REVIEWED <stage> r<k> verdict=<pass|revise> p1=<n> p2=<n> p3=<n> .pm/issue-<id>/review-<stage>-r<k>.md`.
- `pass` means no P1; `revise` means at least one P1. For a plan-set P1, give the location in the exact
  submitted file that needs to change.

## Stage checklists

- [Requirement](requirement.md)
- [Plan set](plan-set.md)
- [Implementation](implementation.md)
- [Integration tests](tests.md)

## Review file

```
verdict: pass | revise
p1: <n>
p2: <n>
p3: <n>
decision-needed: <n>
---
## P1
- [<file>:<line or section>] <what is wrong> → <what to change>
## P2
…
## P3
…
## decision-needed
- <question> — options a) … b) … (recommend a)
```

The header is what `pm-merge`, the plan and the PM read. Keep the body to findings; no restatement of the deliverable, no
praise, no summaries. A finding without a location and a fix is not a finding.

## Severity

- **P1**: contradicts the issue file, `requirement.md` or `decisions.md`; breaks a rule of root `AGENTS.md` or the
  module's `AGENTS.md`; breaks or omits a test criteria line; a real defect; a row of
  `engine/references/security-review.md` not kept; a check changed by the unit it tests; a result that is canned
  rather than computed; evidence missing.
- **P2**: works but diverges from the module's conventions, a sibling file or an existing pattern, or leaves a
  known rough edge.
- **P3**: wording, naming, ordering, nits.
