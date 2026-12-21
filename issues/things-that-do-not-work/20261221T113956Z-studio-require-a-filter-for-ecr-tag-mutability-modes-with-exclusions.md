Issue-Id: 809
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|ecr.repository-mutability|exclusion-without-filter
Issue-Check-Ids:
Issue-Commit: 7b3e30eb524d7d81a3a5fb484e809e2dd9bd16cb

# Require a filter for ECR tag mutability modes with exclusions

> Identified against commit `7b3e30eb524d7d81a3a5fb484e809e2dd9bd16cb`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The ECR repository create and edit forms allow a tag mutability mode with exclusions and no filter.
The local emulator refuses both requests. The developer learns about the missing filter only after submitting.

## Evidence

At the revision above, studio/src/providers/aws/area/services/ecr/repository-form.ts lines 75–105
accept an empty filter list and omit the member. update-api.ts lines 25–35 also omit it.
On aws-emulator 1.0.1347, direct CreateRepository with IMMUTABLE_WITH_EXCLUSION and no filters and
PutImageTagMutability with MUTABLE_WITH_EXCLUSION after removing the last filter both returned
400 InvalidParameterException for imageTagMutabilityExclusionFilters. DescribeRepositories showed
no new repository and no change to the existing filter. Issue 808 probe log in the issue worktree,
output/logs/808-exact-ecr.log lines 2–23. Sending an empty list instead also failed.

## Steps to Reproduce

1. Open Studio on a fresh local emulator and start creating an ECR repository with a unique name.
2. Choose immutable tags with exclusions, leave the filter list empty and submit.
3. Create a repository with mutable tags with exclusions and one wildcard filter, rel-*.
4. Edit the repository, remove that filter without changing the mode and save.

## Expected

Both forms explain that an exclusion mode requires a filter before sending a request with none.
A developer can supply a valid filter or choose a mode without exclusions and submit successfully.

## Out of scope

Changing the emulator or its errors. The request-level refusal checks belong to issue 808.
