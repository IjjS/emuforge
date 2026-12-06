Issue-Id: 772
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area-flash|out-of-view
Issue-Check-Ids: 772
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Bring the AWS area's flash into view when an action below the fold succeeds

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The result of an action in the AWS area is shown in the area's `Flashbar`, which sits in the content target after the notice and before the page's `h1` (`studio/references/aws-area.md`, "Where the line and the notice sit"). When the action is started below the fold and focus returns to where it was started, the flash is above the viewport: the result is announced to a screen reader, and a developer who looks at the screen has to scroll up to see it.

The critique of issue 76 found it on a Kinesis stream's page after "Put record" (P2): the receipt, which holds the shard ID and the sequence number of the answer, ends above the viewport. The `pm` let the finding stand in issue 76, because it is not of that screen: where the flash sits and where focus returns are the area's rules, the flash is the area's shared `area-flash.tsx`, and every screen of the area with an action below the fold shows the same. A fix changes that component and that reference for every service's screens.

## Evidence
- `.pm/issue-76/review-final-3.md` (the critique of issue 76, round 3, on `feat/76` at c90eb2cb), P2: after a successful Put record "the page Flashbar is entirely above the viewport. The receipt ends 295 px above the viewport at 1280x800 and 582 px above it at 390x844, in both themes."
- The same file, Evidence: the shared status region held the whole success announcement and focus returned to "Put record" in all four combinations; captures under `emuforge-76/output/captures/final-3-s3-success-verified/`, logs `emuforge-76/output/logs/critique-3-capture.log` and `critique-3-capture-flash.log` (the worktree's ignored output).
- `.pm/issue-76/decisions.md`, PM decisions, 2026-12-04, on `BLOCKED ... decision-needed critique-p2`: the finding stands in issue 76 and is filed as an issue of the area, MEDIUM.
- `studio/references/aws-area.md`, "Where the line and the notice sit": "A result of an action (the area's `Flashbar`) sits after the notice and before the `h1`."

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a Kinesis stream with two tags.
2. Open the stream's page at 1280x800 and scroll to the Records part.
3. Choose "Put record", enter a partition key and data, and put it.
4. The dialog closes, focus returns to "Put record", and the flash with the shard ID and the sequence number is above the viewport.

## Expected
- After an action of the area succeeds, its result is in view without scrolling, at 1280x800 and at 390x844, in both themes, wherever on the page the action was started.
- The result is still announced once, politely, and the keyboard continues from a predictable place.
- `aws-area.md` says where the flash sits and how it comes into view, and every service's screens follow it.

## Out of scope
The words of any result. A change in one service's page alone. The emulator line under the sticky bars after a route change at 390, which has its own issue (501).
