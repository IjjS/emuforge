Issue-Id: 886
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.focus|sticky-toolbar
Issue-Check-Ids:
Issue-Commit: cdd8d63d18390876e7837b0a5cfbc8e880ba94b8

# Keep focused controls visible below the AWS area toolbar on narrow screens

> Identified against commit `cdd8d63d18390876e7837b0a5cfbc8e880ba94b8`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
On a narrow screen the AWS area's sticky breadcrumb toolbar can cover the entire control that receives keyboard focus after a manual scroll. The page reserves space for Studio's bar but keyboard focus can still land behind the toolbar below it. This affects navigation across services, including KMS, SQS, DynamoDB and SNS. WCAG 2.4.11 requires that author-created content not completely hide the focused component.

## Evidence
Issue 166, fifth detail critique on 1d0ed5a51, at 390 × 844. See the issue worktree's studio/.impeccable/critique/2026-12-26T19-20-56Z__studio-src-providers-aws-area-services-eks.md and output/captures/final5-states/facts.json. The two bars reach 96 px from the top. A control in the 40 px below Studio's 56 px bar can take focus without scrolling into view. A continuous Tab walk without the intervening scroll did not reproduce it.

## Steps to Reproduce
1. Start Studio against a fresh local emulator and open the AWS area at 390 × 844.
2. Open the KMS key creation page. Tab to a form control with another focusable control after it.
3. Without changing focus, scroll until the next control sits entirely behind the sticky breadcrumb toolbar.
4. Press Tab and compare the focused control's bounds with the toolbar. Repeat in reverse with Shift+Tab.

## Expected
- A control receiving keyboard focus after scrolling is visible below the sticky toolbar in either direction.
- Controls already clear of the bars retain their position and the normal focus order.

## Out of scope
Changes to service operations, the EKS activity radio selection behavior and Studio pages outside the AWS area.
