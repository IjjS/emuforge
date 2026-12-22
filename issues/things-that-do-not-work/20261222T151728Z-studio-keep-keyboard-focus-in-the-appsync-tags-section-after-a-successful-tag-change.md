Issue-Id: 839
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|appsync.tags|focus-after-write
Issue-Check-Ids:
Issue-Commit: 69d11abb0e000f8dbb976da5d03ff503e2ecdf62

# Keep keyboard focus in the AppSync tags section after a successful tag change

> Identified against commit `69d11abb0e000f8dbb976da5d03ff503e2ecdf62`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

After accepting a tag change, the AppSync API detail refresh removes the control that opened the dialog. A keyboard user loses their place in Tags. The AWS area dialog rule in studio/references/aws-area.md calls for focus to return to the opener.

## Evidence

Issue 103 implementation review r1 P2 #2, from code inspection. In studio/src/providers/aws/area/services/appsync/pages/api-detail.tsx lines 98–122, the accepted action closes the dialog and starts a new API read. Lines 182–202 replace the entire Tags section during that read. The opener is detached and the replacement has no focus target for this handoff. Confirm the active element in Chromium when reproducing.

## Steps to Reproduce

1. In Studio on a fresh local emulator, create an AppSync GraphQL API with a name and the initial API key authorization mode.
2. Use the keyboard to open Add tag, enter the key stage and value local, and activate Save tag.
3. After the success message and refreshed rows, inspect the focused element and press Tab. Repeat for editing the value and removing the tag.

## Expected

After a successful add or edit, keyboard navigation resumes in the refreshed Tags section. After removal, focus lands on an available control or heading there even when the deleted row is gone. A late read must not take focus from a user who moved elsewhere.

## Out of scope

Tag request semantics, other services, and shared dialog styling.
