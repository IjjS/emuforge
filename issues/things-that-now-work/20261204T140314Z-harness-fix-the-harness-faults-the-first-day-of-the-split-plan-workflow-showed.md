Issue-Id: 788
Issue-Severity: MEDIUM
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|split-plan-workflow|first-day-faults
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 5a412b16ee941b866f1c7aeed42dda7036e2176e

# Fix the harness faults the first day of the split plan workflow showed

> Identified against commit `5a412b16ee941b866f1c7aeed42dda7036e2176e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Six faults of the harness scripts and guides, met on 2026-12-04 while the issues 74, 76, 680, 741, 749 to 755 and
765 ran. None stopped an issue; each cost the pm or a plan a step by hand.

1. `pm-pane new` and `pm-pane reset` print `<pane>: blocked at startup. Inspect with hc read <id>` for a pane that
   is starting normally and goes on to work. It was printed at most starts of the day.
2. `pm-cost` records nothing for an issue: every `cost.json` kept by `pm-archive` on this day holds `calls 0`,
   `cost 0`, `panes 0`, and a live issue shows 0 panes. The day's token figures had to be read from the session
   files by hand.
3. An issue branch reaches `main` with its issue file still open. `pm-merge <id>` accepted `feat/<id>` of issues
   741, 752, 753, 76 and 680 while their files sat in `issues/things-that-do-not-work/`; the pm closed each by hand
   after the merge. `pm-merge` refuses a harness part whose file is open, and does not for an issue branch. The
   plan's `whole-check.md` and `close.md` do not tell a plan to close its issue's file with `pm-issue close` before
   the whole check, with or without units.
4. An issue with no unit (only `tests/integration` changes) needs an `impl` review round on an empty product diff,
   only so that `pm-merge` finds `review-impl-r<k>.md` (issue 741; issues 752, 753 and 765 held the round for the
   same reason).
5. `pm-pane new <id> analyst` without a model opens the analyst on Opus at high effort. The analyst of issue 765
   read 126K tokens a call on average, more than its plan (110K). The role's survey and probe work is meant for a
   smaller model.
6. The plan brief asks for `design.md` from an issue of kind `bug` that has no screen to design (issue 765's plan
   named it in its report).

## Evidence

- 1: the output of `pm-pane reset i680-plan` on 2026-12-04 (two resets, panes `t16g` and `t16s`), each followed by
  a working pane.
- 2: `.pm/archive/{747,748,749,752,753,755,741,765,76,680}/cost.json`.
- 3: `git log --format=%s -- issues` on `main`: the commits `issue: close #741`, `#752`, `#753`, `#76`, `#680`
  after their merges.
- 4: `.pm/archive/741/decisions.md`; the line `pm-merge` printed, "no review-impl-r<k>.md".
- 5, 6: `.pm/archive/765/report.md`.

## Steps to Reproduce

1. `pm-pane new <id> plan --brief …` on any issue: read the last line printed, then `hc read` the pane.
2. Run an issue to its archive; read `.pm/archive/<id>/cost.json`.
3. Take an issue branch whose issue file is open to `ISSUE READY`; run `pm-merge <id>`.
4. Brief an issue whose change is only under `tests/integration`; run `pm-merge <id>` after its tests review.
5. `pm-pane new <id> analyst` with no `--model`; read the pane's label.
6. `pm-brief plan <id>` for an issue of kind `bug`; read the brief's list of stage documents.

## Expected

1. The line is printed only for a pane that did not start.
2. `pm-cost` counts the panes of an issue, live and archived, of both kinds of pane it can read.
3. `pm-merge <id>` refuses an issue branch whose issue file is open on it, as it does a harness part, and the
   plan's closing references say when the plan closes the file.
4. An issue with no product change is merged on its tests review alone, with the reason recorded; no empty round.
5. The analyst's default model and effort are the pm's to set in one place; the owner's word of 2026-12-04 was a
   smaller model than the plan's (the pm recommended Sonnet at high effort).
6. The plan brief asks a design document only of an issue that has one.

## Out of scope

The split workflow itself (issue 751) and what a pane's starting context holds.
