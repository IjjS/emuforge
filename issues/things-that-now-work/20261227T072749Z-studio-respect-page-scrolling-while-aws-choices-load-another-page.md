Issue-Id: 890
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.choice-select|late-page-scroll
Issue-Check-Ids: studio.aws-choice-respects-page-position-on-continuation
Issue-Commit: 8358667952976e8730fed73597cd20b8968f43da

# Respect page scrolling while AWS choices load another page

> Identified against commit `8358667952976e8730fed73597cd20b8968f43da`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

When Load more is slow, moving down the page while the filter still has focus can
result in a jump back to the list when the choices arrive. Without manual scrolling,
a failed page can leave the focused filter hidden under Studio's bar until Retry.
Both affect the shared AWS choice field.

## Evidence

Issue 546, review-final-r18.md lines 19–20. At 390x844 the browser assessment
measured a jump of up to 1839 pixels with page two held for 3.5 seconds. With a
simulated failure the filter occupied y=25–55 behind a bar ending at 56.
From the issue branch root, run
`sed -n '215,226p' studio/src/providers/aws/area/components/choice-select.tsx`.
At the identified commit the second scroll checks activeElement but has no record of
manual page movement. It waits for a read without a failure.

## Steps to Reproduce

1. In the local emulator create a standard SNS topic and more than 50 standard SQS queues.
2. At 390x844 open Create subscription, choose SQS and open the queue list near the bottom.
3. Hold the second ListQueues response in the browser, press Load more and scroll the page
   away without closing the list. Release the response and observe the page position.
4. Repeat without moving the page, returning a recoverable failure instead. Check the
   focused filter against the top bar before pressing Retry.

## Expected

The arrival of more options respects a page scroll made after the request.
Without intervening movement the focused filter stays visible on success and failure.
Retry remains reachable and closing the list does not cause a later focus change.

## Out of scope

Initial placement, window resizing, API pagination and Cloudscape internal styling.
