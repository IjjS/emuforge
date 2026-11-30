Issue-Id: 706
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|events.target-sources|area-sources
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Move EventBridge's queue and topic target sources onto the area's sources

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 679 adds the AWS area's sources of standard SQS queues and standard SNS topics
(`studio/src/providers/aws/area/components/queue-topic-choices.ts`) for S3's event notifications. EventBridge's
target form reads the same lists through a source of its own (`services/events/target-sources.ts`). Two readers of one
list drift apart; a part a second service needs belongs in the area (`studio/references/workflow.md`, stage 2).

## Evidence

- `studio/src/providers/aws/area/services/events/target-sources.ts` on `main`: SQS `ListQueues` with
  `GetQueueAttributes` and SNS `ListTopics` as a choice source of the events service.
- Issue 679's design (`.pm/issue-679/design.md` §3, not tracked) names this follow-up.

## Steps to Reproduce

1. Read `services/events/target-sources.ts` and, once issue 679 is merged, `area/components/queue-topic-choices.ts`.

## Expected

- EventBridge's target form reads queues and topics through the area's sources, extended additively where it needs
  what S3 does not (FIFO targets, which EventBridge takes), with its behaviour and its tests unchanged.

## Out of scope

- Any change to what the EventBridge target form offers.
