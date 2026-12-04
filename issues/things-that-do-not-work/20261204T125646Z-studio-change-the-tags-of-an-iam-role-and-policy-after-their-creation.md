Issue-Id: 783
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|iam.role-and-policy-tags|change-after-creation
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Change the tags of an IAM role and policy after their creation

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
"Create role" and "Create policy" set tags, and the role's and the policy's pages show them (issue 680). After creation no Studio form adds, changes or removes a tag of either: `TagRole`, `UntagRole`, `TagPolicy` and `UntagPolicy` are called by no screen. A developer who needs another tag on a held role or policy uses the AWS CLI. The reference is the same requests sent straight to aws-emulator.

## Evidence
Probed for issue 680 on 2026-12-04 against aws-emulator 1.0.1036 (release 2026.12.03) with the AWS CLI, signed with the emulator's own files; the logs are in the main checkout's ignored `.pm/issue-680/probe/` and are not kept after the issue is archived, so the requirement calls the emulator again:

```
$ aws iam tag-role --role-name p1-min --tags Key=later,Value=1
[exit 0]
$ aws iam list-role-tags --role-name p1-min
{"Tags":[{"Key":"later","Value":"1"}]}
$ aws iam list-policy-tags --policy-arn arn:aws:iam::000000000000:policy/probe/p1-full
{"Tags":[{"Key":"a","Value":"1"}]}
```

(`probe-1.log` lines 127-133 and 145-147.) `TagPolicy`, `UntagPolicy` and `UntagRole` were not sent by that probe; the requirement of this issue probes them first.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator and make a role and a policy, each with one tag.
2. Open the role's page, then the policy's: the tags are shown and nothing changes them.

## Expected
- A developer adds, changes and removes the tags of a held role and of a held customer managed policy with the area's tags field, and the page shows what the emulator holds afterwards.
- The field refuses what the API model refuses, as the create forms' tags fields do.
- An operation the emulator does not implement is said so in the area's own state.
- Each proven by a scenario against the real emulator.

## Out of scope
A role's path and permissions boundary, which no operation changes after creation. Tags of users, groups and instance profiles.
