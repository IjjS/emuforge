Issue-Id: 716
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.navigation|shown-in-entry-marked-no-screen
Issue-Check-Ids:
Issue-Commit: fcfa97c6711088040e19eb06066311ca604b8e7e

# Do not mark an entry shown inside another entry's screens as having no screen

> Identified against commit `fcfa97c6711088040e19eb06066311ca604b8e7e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The AWS area's side navigation marks an entry "No screen yet" when no screen is registered at the entry's own path (`studio/src/providers/aws/area/entry-navigation.ts`, `NO_SCREEN_ENTRY_STATUS`). An entry whose resources are listed inside another entry's screens (`shownIn`, `studio/references/aws-area.md`, "A service's entries") has screens, at another path. Cognito's "Users" and "User pool clients" are such entries: both have a list, a page and forms under a user pool, and the navigation says of both that there is no screen yet.

Reference: the area's own statement. The mark says something that is not so.

## Evidence
- Issue 134's critique of the built app of `feat/134` at `fcfa97c6` (`.pm/issue-134/review-final.md` in the main checkout, outside git; captures `output/captures/final-pages/` of `emuforge-134`): the side navigation lists "Users" and "User pool clients" as "No screen yet"; all three of its reviews saw it.
- `studio/src/providers/aws/area/services/cognito/entries.ts` on `feat/134`: both entries carry `shownIn` naming "User pools".
- `studio/src/providers/aws/area/entry-navigation.ts:7` and `entryHasScreen` of `entries.ts`: the mark follows the entry's own path alone.

## Steps to Reproduce
1. Start EmuForge with `feat/134` merged and open `/aws/cognito/user-pools`.
2. Read the side navigation: "Users" and "User pool clients" carry "No screen yet".
3. Create a user pool, open it, follow "Users": the users' list opens.

## Expected
- An entry with `shownIn` whose named entry has a screen is not marked "No screen yet"; the navigation says where its resources are shown, or leads there, in the area's own words.
- An entry with no screen anywhere keeps its mark.
- The same holds for every service with such entries, not Cognito alone.

## Out of scope
Building any screen. The mark's look, which issue 699 owns. Any engine change.
