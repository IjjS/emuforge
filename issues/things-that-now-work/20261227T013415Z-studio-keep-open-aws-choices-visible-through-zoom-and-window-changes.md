Issue-Id: 889
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.choice-select|resize-open-list
Issue-Check-Ids: studio.aws-choice-keeps-selection-through-reflow
Issue-Commit: cf9a16d05d78ee904befbc8bfca80765225c49e2

# Keep open AWS choices visible through zoom and window changes

> Identified against commit `cf9a16d05d78ee904befbc8bfca80765225c49e2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The AWS area choice field can leave its filter and highlighted items off screen when
the page reflows during a resize. The same choices are visible on reopening the list.
This affects keyboard users changing zoom or rotating the screen during selection.

## Evidence

Issue 546, final critique r15, line 17. At a simulated 150% zoom the queue filter
started 91 pixels above the viewport and the first three highlights were invisible.
Captures in the issue worktree under output/captures/r15-k/ are
z-queue-zoom-low-1280-light.png and h-dlq-wheeled-list-1280-light.png.

## Steps to Reproduce

1. In local Studio create a standard SNS topic and enough standard SQS queues to scroll the picker.
2. Open Create subscription for the topic, select SQS and position the queue field low in a 1280x800 window.
3. Open the queue list, resize to 853x533 and press ArrowDown three times.
4. Separately open the dead-letter queue list at 1280x800, wheel inside the list and reduce the height to 540.

## Expected

After resizing, an open list fits the new width and keeps the filter and keyboard
highlight visible. The next page control remains reachable. If the list closes,
the field retains focus and can be reopened without losing the selection.

## Out of scope

Queue matching, eligibility and emulator requests.
