Issue-Id: 876
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.failure-states|engine-address-wrapping
Issue-Check-Ids:
Issue-Commit: 6145b74e4b7e21da6fd9fc1d34385b6a2aa7dcdb

# Keep the engine IP address together in AWS area connection failures

> Identified against commit `6145b74e4b7e21da6fd9fc1d34385b6a2aa7dcdb`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

At 390 px, the shared AWS area failure message can split the loopback IP inside the
engine address even when the IP itself fits on a line. This makes the local target
hard to read when diagnosing a connection failure.

## Evidence

Issue #546 round 7, `.pm/issue-546/review-final-r7.md:34`, observed a break between
`http://127.0.` and `0.1:8306` in the built app at 6145b74e4. Capture in the issue
worktree: `output/captures/r7-k/r2-queue-retry-failed-390-dark.png`. The address
is rendered by the shared failure states in
`studio/src/providers/aws/area/components/failure-states.tsx`.

## Steps to Reproduce

1. Open Studio at 390 by 844 in dark mode with a fresh local emulator.
2. Create a standard SNS topic and two standard SQS queues. Subscribe one queue and
   set the second as its dead-letter queue.
3. Open subscription settings. In browser developer tools block requests to the
   local engine and retry the saved queue lookup after a failed refresh of that lookup.
4. Inspect the engine address in the failed lookup message.

## Expected

The IP stays together when it fits. The full engine address remains visible and
copyable without horizontal page scrolling.

## Out of scope

Changes to request handling, service-specific settings or connection recovery.
