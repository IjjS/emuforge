Issue-Id: 869
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area-focus|reverse-tab-under-sticky-bars
Issue-Check-Ids:
Issue-Commit: 93f7a3611d333d34c0e5386a8ba1b3d7ce64ef00

# Keep keyboard focus visible below the AWS area toolbar when tabbing backwards

> Identified against commit `93f7a3611d333d34c0e5386a8ba1b3d7ce64ef00`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

At 390 px wide, navigating backwards with Shift+Tab inside an AWS area page can leave the
focused control entirely behind the sticky breadcrumb bar. A keyboard user loses sight of
the active control, including when it is a destructive action.

## Evidence

The #546 built-app critique on 93f7a3611, run r4-ob, reported this for Delete and Refresh on
SNS Publish and for Copy URL on an SQS queue and the notice close button on the SQS list
(`.pm/issue-546/review-final-r4.md:33`). The same behavior on unchanged SQS screens places
this outside the SNS work. Issue #501 covers the emulator line after navigation.

## Steps to Reproduce

1. Run Studio against a fresh local emulator and open a 390 by 844 viewport in Chromium.
2. Create a standard SNS topic, open its Publish tab and move focus into the form.
3. Scroll until the page actions are above the visible area. Press Shift+Tab back through
   the controls to Delete and Refresh, checking the focused element against the fixed bars.
4. Repeat on an SQS queue created in the same emulator, moving back to Copy URL.

## Expected

As keyboard focus moves backwards, the focused control remains visible below the sticky bars.
The user can identify the active control without manually scrolling.

## Out of scope

Changes to service actions, keyboard order or the route-change behavior tracked by #501.
