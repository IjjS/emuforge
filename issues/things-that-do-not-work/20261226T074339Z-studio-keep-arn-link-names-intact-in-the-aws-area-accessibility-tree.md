Issue-Id: 867
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.value-text|address-accessible-spacing
Issue-Check-Ids:
Issue-Commit: 1a601b90933d17f0c89035b1d6d03f32478ea73a

# Keep ARN link names intact in the AWS area accessibility tree

> Identified against commit `1a601b90933d17f0c89035b1d6d03f32478ea73a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Chromium exposes extra spaces between parts of an ARN rendered as an address in Studio.
The queue ARN returned by the local emulator's ListSubscriptionsByTopic has no such spaces.
Someone reading the endpoint through the accessibility tree gets a different identifier.

## Evidence

The built SNS screen critique for #546 at 0e332fb2c reported `arn: aws: sqs: …` in Chromium's
accessibility tree (.pm/issue-546/review-final-r3.md:32). The shared address renderer is in
studio/src/providers/aws/area/components/value-text.tsx:50–57 and its styles in value-text.css:14–20.
The cause has not been isolated.

## Steps to Reproduce

1. In Studio connected to a fresh local emulator, create a standard SQS queue and an SNS topic.
2. Subscribe that queue to the topic. Open the topic's Subscriptions tab in Chromium.
3. Inspect the Endpoint link in Chromium's accessibility tree. Compare its name with the queue
   endpoint returned by ListSubscriptionsByTopic in the engine response.

## Expected

The accessible name gives the exact ARN without extra whitespace, including when the address
wraps. The visible address and the destination of the link remain unchanged.

## Out of scope

Changes to subscription behavior, resource routing or the emulator response.
