Issue-Id: 708
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito|groups
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build the Cognito group screens: a pool's groups and their members

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
`/aws/cognito/groups` shows the area's "no screen yet" page, and a user's page (issue 134) does not show the user's groups. The emulator holds a pool's groups and their members.

Reference: the AWS console's Amazon Cognito screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the user pool screens of issue 134 are: screens of the AWS area in `services/cognito/`, under the pool gate where they belong to a pool, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.757 (release 2026.11.28) on a probe emulator of its own, signed with that emulator's files, while planning issue 134 (logs under `.pm/issue-134/probe/` in the main checkout, outside git):

```
$ aws cognito-idp list-groups --user-pool-id <pool>                      -> 200 {"Groups":[]}
$ aws cognito-idp create-group --user-pool-id <pool> --group-name admins --description "The admins" --precedence 1 --role-arn arn:aws:iam::000000000000:role/p134-none   -> 200, the group with those members
$ aws cognito-idp create-group --user-pool-id <pool> --group-name admins   -> GroupExistsException: A group with the name already exists.
$ aws cognito-idp create-group --user-pool-id <pool> --group-name "has space"   -> InvalidParameterException (1 validation error … at 'groupName')
```
`GetGroup`, `UpdateGroup` (changes only what is sent), `DeleteGroup`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `ListUsersInGroup` and `AdminListGroupsForUser` all answered 200 (`probe-2.short`, "## groups"). None answered 501.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a user pool, a group in it and a user in the group with the AWS CLI.
2. Open `/aws/cognito/groups`: the page says there is no screen yet.
3. Open the user's page: it does not name the group.

## Expected
- A pool's groups are listed under the pool; one opens on its page with its description, precedence, role and members.
- A group can be created, changed and deleted; a user can be added to and removed from a group; a user's page shows its groups.
- The entry "Groups" leads to a screen (shown inside a user pool).
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Cognito follow-ups of issue 134 hold.
