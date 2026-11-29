Issue-Id: 715
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|aws-area.screens|crumb-from-a-read
Issue-Check-Ids:
Issue-Commit: 05f72d4a114f7f5caa5f4c22751c7951575e3dc7

# Let a screen of the AWS area name its crumb and document title from what it read

> Identified against commit `05f72d4a114f7f5caa5f4c22751c7951575e3dc7`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A screen of the AWS area gives its crumbs and its document title as a function of its address alone (`studio/src/providers/aws/area/screens.ts`: `crumbs: ScreenCrumbs | ((params, query) => ScreenCrumbs)`). A resource whose address holds an id and not its name can therefore be named in the crumbs and the browser tab only by that id. The Cognito screens of issue 134 show `User pools > us-east-1_099b3bf40 > Users` and a client's 26-character id where the developer knows the pool and the client by their names; the page's heading shows the name once the pool is read, the crumb and the tab never do.

Reference: the AWS console's Amazon Cognito screens, read for UX only, whose crumbs name a user pool by its name; and the area's own screens of resources addressed by name (a CloudWatch alarm, an SQS queue), whose crumbs do name them.

## Evidence
- `studio/src/providers/aws/area/screens.ts` at this commit: a screen's `crumbs` and `title` take the parameters' values and the address's query, nothing a page has read.
- `studio/src/providers/aws/area/services/cognito/screens/user-pool.ts` on `feat/134` (its comment: "The crumbs and the title of a screen come from its address alone, so S3's …"): the crumb is the pool id.
- Issue 134's `decisions.md`, PM decisions, 2026-11-29: the crumb and the title show the pool id and the client id, the heading the name, because no file of `services/cognito/` can do otherwise; worker `s2` raised it while building the pool gate.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator and create a user pool named `my-app-users`.
2. Open its page in Studio, then its "Users".
3. The crumbs and the browser tab's title show the pool's id; only the heading of the pool's page shows `my-app-users`.

## Expected
- A screen can give the text of a crumb and of the document's title from a read its page made; until that read answers, and when it fails, the crumb shows what the address gives.
- The Cognito screens name a user pool and a user pool client by their names in the crumbs and the title, with the id still in the address.
- No secret, token or password can reach a crumb or a title through it.
- The screens of the other services show the same crumbs and titles as before.

## Out of scope
Changing any address. Any other service's screens beyond keeping them as they are. Any engine change.
