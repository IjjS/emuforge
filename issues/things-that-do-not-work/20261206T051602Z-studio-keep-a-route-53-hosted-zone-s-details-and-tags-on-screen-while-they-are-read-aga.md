Issue-Id: 805
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53.zone-page|refresh-shows-loading-again
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Keep a Route 53 hosted zone's details and tags on screen while they are read again

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
On a hosted zone's page (issue 77) every read of the zone again, after "Edit comment" is saved, after a record is changed, and after the page's "Refresh", starts from nothing: "Details" goes back to "Loading hosted zone" until the read answers, and the header's "Edit comment" and "Delete" are unavailable for that moment. "Tags" does the same after "Manage tags" is saved. The values were on screen a moment before and are, but for the change just made, the same.

The implementation review of issue 77 raised it (r1, P3). It was left, because the confirmed unit lines of the units `s1` and `s3` describe what the page and the delete dialog show while a read is out and the critique passed the page as built: keeping the earlier value is a change of behaviour with its own criteria, not a correction.

## Evidence
- `.pm/issue-77/review-impl-r1.md`, P3: "[…/route53/queries.ts:28, zone-queries.ts:25; pages/zone-page.tsx:94] Every refresh of the zone read (after \"Edit comment\" is saved, after any record change, after \"Refresh\") puts `visit` in the query key. That starts a new query with no data, so Details briefly goes back to \"Loading hosted zone\" and the header's \"Edit comment\" and \"Delete\" turn unavailable. Tags do the same."
- At this commit: `studio/src/providers/aws/area/services/route53/queries.ts` (`useHostedZone`, the key holds `visit`), `zone-queries.ts` (`useZoneTags`, the same) and `pages/zone-page.tsx` (Details shows "Loading hosted zone" while the zone is undefined).
- `.pm/issue-77/decisions.md`, Review decisions, `review-impl-r1.md`: left and filed at the close.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a hosted zone.
2. Open the zone's page in Studio and save a new comment with "Edit comment".
3. While the zone is read again, "Details" shows "Loading hosted zone" in place of the zone's values, and "Edit comment" and "Delete" are unavailable.

## Expected
- While a zone that is on screen is read again on the same page, "Details" keeps the values it showed, and the header's actions stay as they were, until the read answers.
- "Tags" keeps its rows the same way while the tags are read again.
- The answer of the newest read is what is shown at the end, whatever order the answers come in; a read that fails shows its failure, not the earlier values as current.
- The first read of a page still shows "Loading hosted zone".
- The unit tests of the page hold these lines.

## Out of scope
The records list's own paging and refresh. The hosted zones list. Any other service's pages.
