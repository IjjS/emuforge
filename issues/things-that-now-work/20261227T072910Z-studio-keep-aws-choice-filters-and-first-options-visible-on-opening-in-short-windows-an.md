Issue-Id: 891
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.choice-select|opening-placement
Issue-Check-Ids: studio.aws-choice-opens-with-first-resource-visible studio.aws-choice-shows-none-and-no-match-together
Issue-Commit: 7a20fc984a366dfa07a8c27a6c6147aad9fd0465

# Keep AWS choice filters and first options visible on opening in short windows and below fixed bars

> Identified against commit `7a20fc984a366dfa07a8c27a6c6147aad9fd0465`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The shared AWS choice selector can open upward behind Studio's fixed bars. The
filter and first option are then hidden even though the filter has focus. In a
short window, the fixed None option can also obscure the no-match message.
This affects queue and role choices on SNS screens. The applicable reference is
Studio's AWS area Cloudscape policy in studio/references/aws-area.md, lines 246–255
and 277.

## Evidence

Issue 546 final critique r18, lines 15–16, on product commit 8358667952.
Captures in the issue worktree under output/captures/ include:

- r18-create/c10-firehose-roles-open-390-dark.png
- r18-create/c2-queue-open-390-dark.png
- r18-empty/e-dlq-640x400-390-dark.png
- r18-empty/e-dlq-320x256-typed-390-dark.png

## Steps to Reproduce

1. Create a standard SNS topic and enough standard SQS queues in the local emulator
   to fill the available list height.
2. At 390x844 in Studio, open Create subscription for the topic and choose SQS.
   Position the dead-letter queue field low on the page and open it with Enter.
   Check the filter and first option against the fixed bars. Repeat with a pointer.
3. Open the same field at 640x400 and 320x256. Type a prefix no queue has.
   Check the message and the None option.

## Expected

The focused filter, its typed text and first available option are visible on opening
below the fixed bars. In short windows an option can be seen and selected by keyboard
or pointer. The no-match message is readable separately from None.
Use only published Cloudscape behavior and the surrounding page layout.

## Out of scope

Private component overrides and expandToViewport are excluded by the area rules.
Resizing an already open list (#889) and delayed page scrolling (#890) are separate.
