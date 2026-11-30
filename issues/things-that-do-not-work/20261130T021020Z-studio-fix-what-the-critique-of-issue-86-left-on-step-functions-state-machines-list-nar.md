Issue-Id: 722
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|states.machine-list|critique-86-p3
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Fix what the critique of issue 86 left on Step Functions' State machines list: narrow widths, the page counter, focus and announcements

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

What the critique of issue 86 found on the State machines list (S1, `/aws/states/`) and did not hold the issue up
for (P3 only; every P0, P1 and P2 was fixed in the issue). The screen works; these are rough edges:

- Starting an execution takes two clicks from the list (the row, then the machine's page).
- At 390 only Name and Type are in view; Creation time wraps or is off-screen and rows are about 100 px tall.
- There is no filter over the loaded page.
- The header counter is per page: "(25+)" on page 1 can read as a total, page 2 reads "(3)", and a page past the end
  reads "(0)" while machines exist.
- Emptying the page by Refresh is not announced.
- After the hand-over from a machine's page (a delete there), focus lands on the emulator line section, not on the
  flash or the heading.
- With the delete dialog open, a read that shows the machine gone leaves the dialog asking to delete it.
- A row with no `creationDate` is recorded as -1 in the deleted-machine memory, so a machine made again without a date
  would stay hidden. The emulator always sends the date, so this is latent.

## Evidence

The impeccable critique of issue 86 on the built app of `feat/86`, rounds 1 to 11 (`.pm/issue-86/review-final-r1.md` to `review-final-r11.md`, kept under `.pm/archive/86/`; snapshots under `studio/.impeccable/critique/` in the worktree). Each line below is a P3 the issue did not hold up for, still listed as unchanged in the last round that scored the screen. Paths are under `studio/src/providers/aws/area/services/states/`.

- Round 1: two clicks to start (`pages/state-machine-list-page.tsx`).
- Round 2: `pages/state-machine-list-page.tsx:134-152` (390 widths), no filter.
- Round 5: `pages/state-machine-list-page.tsx:53-55, 199` (counter: page 1 "(25+)", page 2 "(1)", past the end "(0)");
  Refresh emptying not announced.
- Round 10: focus after the hand-over from S3 (crit B, probe 3).
- Round 11: `queries.ts:67, :70-74, :97-99` (the -1 record); the open dialog after the row went (crit B, 4c); "(25+)".

## Steps to Reproduce

1. Start a fresh emulator and Studio; create 26 state machines.
2. Open State machines at 390x844: only Name and Type are in view.
3. Go to page 2, delete its machines from another tab, choose Refresh: the counter reads "(0)" and nothing is said.
4. Open a machine, delete it there: on the list, focus is on the emulator line section.

## Expected

- At 390 a row's name, type and creation time can be read without a sideways scroll.
- The counter says what it counts on every page; a page emptied by Refresh is announced.
- After the hand-over focus is on the flash or the heading.
- The delete dialog closes or says so when a read shows its machine gone.
- A machine without a creation date is not kept hidden after the emulator stops listing the deleted one.

## Out of scope

Links into other services' screens (requirement of issue 86, section 5). Versions, aliases and the other follow-ups
(#700 to #704).
