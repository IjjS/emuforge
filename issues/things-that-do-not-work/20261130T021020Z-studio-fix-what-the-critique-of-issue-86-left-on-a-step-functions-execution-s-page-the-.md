Issue-Id: 726
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|states.execution|critique-86-p3
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Fix what the critique of issue 86 left on a Step Functions execution's page: the live read, the failure alert, the stop's edge cases

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

What the critique and the implementation review of issue 86 found on an execution's page (S6) and did not hold the
issue up for (P3 only). The page works; these are rough edges:

- Nothing says the page reads itself every 2 s while the execution runs.
- Redrive shows disabled on an execution that cannot be redriven (Succeeded).
- At 390 the history shows only ID and Type, and the sticky column is ID, so the event type scrolls away.
- The failure alert has no Error and Cause labels and differs from Start execution's; a run the user stopped (ABORTED)
  is shown as an error alert beside a grey Aborted status.
- The end is announced twice at the same instant: by the page and by the area flash's announcer.
- If a confirmed Stop meets the 2-second read that sees ABORTED first, "ended: Aborted" shows briefly before the
  "stopped" flash.
- When the stop is refused because the run ended, the flash does not say that the typed Error and Cause were not sent.
- When every read after the stop fails, the page says "Execution X stopped." above the read failure with no status,
  and focus falls to the body; a read after the stop that still said RUNNING would say "ended: Running".
- Code: the stop dialog is closed from an effect, not from the render-time branch that already closes it when the run
  ends; the dialog's `onPendingChange` has no case of its own; no unit test of a failed or not-found read after the stop.

## Evidence

The impeccable critique of issue 86 on the built app of `feat/86`, rounds 1 to 11 (`.pm/issue-86/review-final-r1.md` to `review-final-r11.md`, kept under `.pm/archive/86/`; snapshots under `studio/.impeccable/critique/` in the worktree). Each line below is a P3 the issue did not hold up for, still listed as unchanged in the last round that scored the screen. Paths are under `studio/src/providers/aws/area/services/states/`.

- Round 1: `pages/execution-page.tsx` (no live hint; Redrive).
- Round 2: `components/history-table.tsx:69-78, 120` (sticky column); `components/execution-details.tsx:86-97` (alert).
- Round 3: `components/execution-details.tsx:82-98` (ABORTED as error).
- Round 6: `pages/execution-page.tsx:100` and `area/components/area-flash.tsx:44-56` (twice announced);
  `pages/execution-page.tsx:84-118` (the race); `:101-110` (typed Error and Cause); `components/history-table.tsx` (390).
- Round 7: `pages/execution-page.tsx:102, :124`; `pages/execution-page.test.tsx`.
- Round 8: `pages/execution-page.tsx:150-160, :175, :241` and `:161-173`.
- Implementation review r3 (`.pm/issue-86/review-impl-r3.md`): `components/stop-execution-dialog.test.tsx:33-53`;
  `pages/execution-page.tsx:120-138` against `:93-97`.

## Steps to Reproduce

1. Start a fresh emulator and Studio; create a Standard machine with a Wait state of 10 s and start it.
2. Watch the execution's page: nothing says it reads again; with a screen reader the end is said twice.
3. Start it again and Stop it: a red alert beside a grey "Aborted".
4. At 390x844 scroll the history sideways: the event type leaves the view.

## Expected

- A sign that the page reads itself while the run is live; Redrive only where it can apply.
- Type sticky in the history at 390; the failure alert with labelled Error and Cause, the same as Start execution's,
  and not an error for a run the user stopped.
- One announcement of the end; no brief "ended" before "stopped"; the flash says typed text was not sent.
- With no status read after a stop, a plain sentence and focus on Retry; RUNNING not called ended.
- The stop dialog closed by the render-time branch, with a test of its own `onPendingChange` and of the failed reads.

## Out of scope

Redrive's own behaviour beyond when it is shown.
