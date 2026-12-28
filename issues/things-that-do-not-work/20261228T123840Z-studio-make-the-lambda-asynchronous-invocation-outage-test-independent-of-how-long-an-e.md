Issue-Id: 906
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: worker
Issue-Key: studio|lambda.function-async-invocation.test|timing-dependent
Issue-Check-Ids:
Issue-Commit: e38d9661e797f2ec559cc28ce38d0f173ed4c078

# Make the Lambda asynchronous invocation outage test independent of how long an earlier flash stays

> Identified against commit `e38d9661e797f2ec559cc28ce38d0f173ed4c078`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

`studio/src/providers/aws/area/services/lambda/pages/function-async-invocation.test.tsx`, "updates only the kept age
after the current settings are read", saves twice. After the second save, line 910 asserts at once that the page shows
two "Asynchronous invocation settings saved." messages, and its comment says the first is the earlier save's. The area's
flash shows a new result in place of every item shown (`components/page-flash.ts`), so the earlier message is not
promised to be there. The assertion can pass or fail with the time between the two saves. The likely cause, not proven,
is that the earlier item is counted only while it is still leaving the page. The other saves of the file expect one
message.

## Evidence

- The fast check of `feat/637-s4` at `e38d9661`, a branch that changes only KMS files, failed on this test alone: 10544
  of 10545 unit tests passed. The case "health first" gave
  `AssertionError: expected [ Array(1) ] to deeply equal [ …(2) ]` at line 910 after 2059 ms. The case "action first"
  passed in the same run after 1496 ms. Log: `output/logs/check-studio-unit.log` in the worktree `emuforge-637-s4`.
- The outage group of the file run alone, twice at the same time, passed both times (8 of 8).

## Steps to Reproduce

1. In `studio/`, run the whole unit suite on a busy machine.
2. Read the result of "updates only the kept age after the current settings are read". It fails in some runs. Run alone
   it passes.

## Expected

- The test passes however long the second save takes.
- It asserts that the second save is reported as saved, and does not depend on the earlier message still being shown.

## Out of scope

- How the area's flash replaces its items.
- The Lambda screens themselves.
