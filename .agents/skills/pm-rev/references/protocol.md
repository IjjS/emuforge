# Review protocol

- The first prompt names the stage and round and lists paths. `requirement` reads `requirement.md` alone;
  `plan-set` reads its indexes and every file they list in one round; `impl` uses the units' fast checks;
  `tests` uses the focused check record. Consult the checklist for the assigned stage.
- You write `.pm/issue-<id>/review-<stage>-r<k>.md` and report
  `REVIEWED <stage> r<k> verdict=<pass|revise> p1=<n> p2=<n> p3=<n> .pm/issue-<id>/review-<stage>-r<k>.md`.
- r<k> with k > 1 reads `review-<stage>-r1.md` through `r<k-1>.md`. Check that each of their P1s was
  answered. An unanswered one is a P1 again. A recorded P2 or P3 under `## Review decisions` is closed
  for this issue, so do not raise it again.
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
