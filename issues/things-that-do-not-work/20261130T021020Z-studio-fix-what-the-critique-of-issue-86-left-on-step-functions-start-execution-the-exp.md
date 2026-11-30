Issue-Id: 725
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|states.start|critique-86-p3
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Fix what the critique of issue 86 left on Step Functions' Start execution: the Express start, the name rule, narrow widths

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

What the critique of issue 86 found on Start execution (S5) and did not hold the issue up for (P3 only). The page
works; these are rough edges:

- Nothing before an Express start says that the result will appear on this page.
- The name rule always shows under an optional field.
- At 390 the title does not name the machine, and the Express result heading leaves ": Succeeded" at the start of a line.
- "Cancel" stays after an Express result, where there is nothing left to cancel.

## Evidence

The impeccable critique of issue 86 on the built app of `feat/86`, rounds 1 to 11 (`.pm/issue-86/review-final-r1.md` to `review-final-r11.md`, kept under `.pm/archive/86/`; snapshots under `studio/.impeccable/critique/` in the worktree). Each line below is a P3 the issue did not hold up for, still listed as unchanged in the last round that scored the screen. Paths are under `studio/src/providers/aws/area/services/states/`.

- Round 1: `pages/start-execution-page.tsx` (no sentence before an Express start; the name rule; the title at 390).
- Round 2: `components/express-result.tsx:58` (the heading's line break at 390); `pages/start-execution-page.tsx:192-201`
  ("Cancel").

## Steps to Reproduce

1. Start a fresh emulator and Studio; create an Express machine of one Pass state.
2. Open Start execution at 390x844: the title does not name the machine; nothing says where the result appears.
3. Start it: the heading breaks before ": Succeeded"; "Cancel" is still offered.

## Expected

- One sentence for an Express machine says the result is shown here.
- The name rule shows on input or on an error; the title names the machine at 390.
- The result's status reads on one line with the heading; after a result the page offers the way back to the machine.

## Out of scope

The failure alert's form shared with the execution's page (#726).
