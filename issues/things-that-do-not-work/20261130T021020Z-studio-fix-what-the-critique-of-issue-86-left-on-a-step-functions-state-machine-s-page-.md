Issue-Id: 724
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|states.machine|critique-86-p3
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Fix what the critique of issue 86 left on a Step Functions state machine's page: section order, Deleting, the two Refresh buttons, narrow widths

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

What the critique and the implementation review of issue 86 found on a state machine's page (S3) and did not hold the
issue up for (P3 only). The page works; these are rough edges:

- The definition comes after Tags; Delete is the first header action.
- Two identical refresh buttons, both named "Refresh" (the page's and the executions'), with different scopes.
- A RUNNING row of the executions table is not read again without Refresh.
- The tags key column's `minWidth: '28ch'` pushes Value to the far right at 1280.
- Delete stays enabled while the machine is `DELETING`, and Deleting uses Running's icon.
- Delete's disabled condition and its reason cannot be reached while the header renders.
- The reasons mix sentences with a period and fragments without ("No engine connection", "Select a state
  machine.", "The state machine is being deleted."); the area has no written rule for them. "No engine connection"
  is new text, not among issue 86's requirement texts.
- At 390 the executions' Start and Stop time are off-screen with no cue, and long definition lines wrap to the left
  edge and break the indentation.

## Evidence

The impeccable critique of issue 86 on the built app of `feat/86`, rounds 1 to 11 (`.pm/issue-86/review-final-r1.md` to `review-final-r11.md`, kept under `.pm/archive/86/`; snapshots under `studio/.impeccable/critique/` in the worktree). Each line below is a P3 the issue did not hold up for, still listed as unchanged in the last round that scored the screen. Paths are under `studio/src/providers/aws/area/services/states/`.

- Round 1: `pages/state-machine-page.tsx` (order, the two refresh icons, Delete first).
- Round 2: `components/executions-table.tsx:76` (RUNNING rows).
- Round 5: `pages/state-machine-page.tsx:106` (tags key width).
- Round 6: `components/executions-table.tsx:97` (390).
- Round 7: `pages/state-machine-page.tsx:43, :218-219` (unreachable reason).
- Round 9: `pages/state-machine-page.tsx:40, :216-219`, `pages/state-machine-list-page.tsx:32-33` (reasons, DELETING);
  `components/definition-view.tsx` (390).
- Round 11: the two "Refresh" names (crit A).
- Implementation review r3 (`.pm/issue-86/review-impl-r3.md`): `pages/state-machine-page.tsx:42-43` ("No engine
  connection").

## Steps to Reproduce

1. Start a fresh emulator and Studio; create a Standard machine with a Wait state of 60 s and start it.
2. Open the machine: Tags come before the definition; the RUNNING row does not change until Refresh.
3. Use a screen reader's button list: two buttons named "Refresh".
4. At 390x844, the executions' times are off-screen and the definition's long lines lose their indentation.

## Expected

- The definition before Tags, Delete last, each refresh named for what it reads.
- RUNNING rows read again while shown; the tag columns sized to their content.
- Delete unavailable on a `DELETING` machine, with its own icon for Deleting; no unreachable reason.
- One written form for reasons in the area, used here.
- At 390 the times and the definition read without losing their place.

## Out of scope

Versions and aliases (#700).
