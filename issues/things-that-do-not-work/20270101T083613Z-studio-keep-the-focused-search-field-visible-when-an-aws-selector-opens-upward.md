Issue-Id: 911
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.choice-select|upward-search-covered
Issue-Check-Ids:
Issue-Commit: e15aeea694b9418b2f75ea1ed387a9af1d6e6a36

# Keep the focused search field visible when an AWS selector opens upward

> Identified against commit `e15aeea694b9418b2f75ea1ed387a9af1d6e6a36`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

On Studio's AWS ECR Create repository screen the shared selector can open above its trigger
with the focused search field behind the sticky toolbar. A keyboard user can type but cannot
read the query without scrolling. Recheck on main after #891 changes the shared selector.

## Evidence

Issue #909 ECR creation critique, review-final.md, second P2, emulator 1.0.1530.
In the #909 worktree, output/captures/final-ecr-states/kbd-open-1280.png shows the field
at y=38–68 and kbd-open-390.png at y=30–60. The toolbar covers the first 56 pixels.

## Steps to Reproduce

1. In a fresh local emulator create 14 symmetric encryption keys through Studio's KMS area.
2. At 1280×800 open /aws/ecr/repositories/create and select KMS.
3. Tab to the key selector with its trigger near the bottom of the viewport.
4. Press Enter so the list opens upward. Type into the focused search field without scrolling.
5. Repeat at 390×844.

## Expected

At both sizes the focused search field opens fully below the sticky toolbar.
The typed query is visible without manual scrolling.

## Out of scope

Loading additional pages, backward tab navigation, ECR encryption options and key eligibility.
