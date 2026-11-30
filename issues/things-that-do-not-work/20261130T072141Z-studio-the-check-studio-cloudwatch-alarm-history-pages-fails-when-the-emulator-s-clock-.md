Issue-Id: 737
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|cloudwatch-alarm-history-pages|check-seeds-by-client-clock
Issue-Check-Ids: studio.cloudwatch-alarm-history-pages
Issue-Commit: b6120f49481bb86166a92fbe51a438ffbb510967

# The check studio.cloudwatch-alarm-history-pages fails when the emulator's clock is behind the machine's

> Identified against commit `b6120f49481bb86166a92fbe51a438ffbb510967`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The integration check `studio.cloudwatch-alarm-history-pages` (`tests/integration/studio/cloudwatch-alarm-page.spec.ts`,
written in issue 70) failed once in the whole check of `feat/696`, a branch that changes no product source and no
integration file. It passed in that branch's whole check an hour earlier and in the push runs of `3392b5cd`,
`5b93f870` and `353c7d6a`.

The check seeds 26 state changes whose summaries repeat in pairs, and needs every history item to read unlike every
other by its time (to the second), type and summary. To get there it makes change i only once the machine's own
clock (`Date.now()`) has passed the second in which change i-2 was answered. The emulator stamps each item with its
own clock, in its container. When that clock is a few milliseconds behind the machine's, a change sent just after
the machine's second turned is still stamped with the second before, the same as the change two before it. The
failed run shows exactly that shape: 25 distinct rows of 27, which is the two collisions of changes 0 with 2 and
1 with 3 (changes 2 and 3 were sent 4 ms apart, right after the wait ended). The offset between the two clocks was
not measured; it is inferred from that count and from the seeding code.

The check so takes the agreement of two clocks as its passing condition.

## Evidence

- Whole check of `feat/696` at `b6120f49`, 2026-11-30T16:20:46+09:00, emulator 1.0.828 (commit `8efedad2`):
  `integration` 595 passed, 1 failed. The record and the check's log are in the worktree `emuforge-696`
  (`output/checks/2026-11-30T162046.json`, `output/integration/logs/studio.cloudwatch-alarm-history-pages.log`).
- The failed line: "every history item, directly, reads unlike every other by its time, type and summary",
  `Expected: 27`, `Received: 25`. It fails before the page is opened, on the emulator's own answer to
  `DescribeAlarmHistory`; Studio is not involved.
- The seeding: `cloudwatch-alarm-page.spec.ts`, the loop of 26 `setState` calls at the start of the test, and its
  comment ("a change is made in a later second than the change two before it").

## Steps to Reproduce

Run `studio.cloudwatch-alarm-history-pages` against an emulator whose clock is some milliseconds behind the
machine's. It does not fail on every run.

## Expected

The seeding makes the history items distinct by what the emulator answers, not by the machine's clock: for
instance it reads the stamp the emulator gave the change two before (`DescribeAlarmHistory`) and makes the next
change once the emulator's answer shows a later second, or gives each change a summary of its own if the emulator
keeps one. No elapsed time and no agreement of clocks is the passing condition.

## Out of scope

The alarm page and its history table; the other checks of the file.
