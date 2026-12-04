Issue-Id: 786
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|lambda.event-sources-tab-order-case|asserts-before-late-read
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Make the order case of Lambda's event sources tab wait for the late read before it asserts

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The (order) case of `studio/src/providers/aws/area/services/lambda/components/event-sources-tab.test.tsx` (lines 606-634 on this commit) is meant to show that a stale read, the FIFO queue's `GetQueueAttributes` answering late, does not put queues into the "Stream" list. It awaits only that fetch's `Response` (`await fifoAttributes.mock.results[0]?.value`). The SDK's reading of the body, the query function's return and TanStack Query's notification come on later ticks, so the assertion `toEqual([STREAM_ARN])` runs before the late read has run its course: the case would pass even if that read's queues reached the list. The product's behaviour is not in question; the case does not hold what its line of the criteria asks.

## Evidence
- `.pm/archive/680.md` names the implementation review's third round (`review-impl-r3.md`, pass, P2 2) on `feat/680` at 653e7759, which found it; the adopted finding of the first round (Lambda 8) asked for the wait, and half of it was answered (the dropdown holds only the stream).
- The case at lines 606-634 of the file on this commit.

## Steps to Reproduce
1. In `event-source-choices` (or where the tab takes a source's read), let a late queue read's result reach the "Stream" list.
2. Run `event-sources-tab.test.tsx`.
3. The (order) case still passes.

## Expected
- The (order) case waits on a settled state before it asserts (for example the query client no longer fetching, or the queue source's read having returned), and fails when a late queue read reaches the "Stream" list.
- No other case of the file changes.

## Out of scope
The event sources tab's behaviour. The other (order) cases of issue 680's units.
