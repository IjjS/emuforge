Issue-Id: 711
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito|identity-pools
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build the Cognito identity pool screens: list, detail, create, update and delete

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
`/aws/cognito/identity-pools` shows the area's "no screen yet" page. The emulator holds identity pools (the sub-service Cognito Identity, model `cognito-identity`).

Reference: the AWS console's Amazon Cognito screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the user pool screens of issue 134 are: screens of the AWS area in `services/cognito/`, under the pool gate where they belong to a pool, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.757 (release 2026.11.28) on a probe emulator of its own, signed with that emulator's files, while planning issue 134 (logs under `.pm/issue-134/probe/` in the main checkout, outside git):

`ListIdentityPools` (`MaxResults` required, up to 60), `CreateIdentityPool` (a name with a space accepted), `DescribeIdentityPool`, `UpdateIdentityPool`, `DeleteIdentityPool`, `GetIdentityPoolRoles`, `SetIdentityPoolRoles`, `ListIdentities` (`MaxResults` required), `GetId`, `TagResource` and `ListTagsForResource` all answered 200 (`probe-3.short`, `probe-4.log` 7). None answered 501.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator and make an identity pool with `aws cognito-identity create-identity-pool`.
2. Open `/aws/cognito/identity-pools`.
3. The page says there is no screen yet.

## Expected
- The emulator's identity pools are listed a page at a time; one opens on its page with its settings, roles and tags; a pool can be created, changed and deleted.
- A pool's identities are reached from its page (`ListIdentities` gives no entry of its own: two required members).
- The entry "Identity pools" leads to a screen.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Cognito follow-ups of issue 134 hold.
