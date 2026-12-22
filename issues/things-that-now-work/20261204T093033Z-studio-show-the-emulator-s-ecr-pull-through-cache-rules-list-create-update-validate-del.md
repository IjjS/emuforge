Issue-Id: 759
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ecr|pull-through-cache-rules
Issue-Check-Ids: studio.ecr-rules-list-external studio.ecr-rules-create studio.ecr-rules-edit studio.ecr-rules-delete studio.ecr-request-rules-list studio.ecr-request-rules-next studio.ecr-request-rule-read studio.ecr-request-rule-read-missing studio.ecr-request-rule-read-anonymous studio.ecr-request-rule-read-cleared studio.ecr-request-rule-create-minimal studio.ecr-request-rule-create-role studio.ecr-request-rule-create-secret studio.ecr-request-rule-create-secret-role studio.ecr-request-rule-create-prefix studio.ecr-request-rule-create-prefix-role studio.ecr-request-rule-create-prefix-secret studio.ecr-request-rule-create-prefix-secret-role studio.ecr-request-rule-create-type studio.ecr-request-rule-create-type-role studio.ecr-request-rule-create-type-secret studio.ecr-request-rule-create-type-secret-role studio.ecr-request-rule-create-type-prefix studio.ecr-request-rule-create-type-prefix-role studio.ecr-request-rule-create-type-prefix-secret studio.ecr-request-rule-create-type-prefix-secret-role studio.ecr-request-rule-update-credential studio.ecr-request-rule-update-role studio.ecr-request-rule-update-both studio.ecr-request-rule-update-clear studio.ecr-request-rule-update-replace-clear studio.ecr-request-rule-update-missing studio.ecr-request-rule-validate-missing studio.ecr-request-rule-delete-missing studio.ecr-request-rule-create-duplicate studio.ecr-request-rule-create-auth-required studio.ecr-request-rule-update-secret-gone studio.ecr-request-rule-validate-valid studio.ecr-request-rule-validate-invalid studio.ecr-request-rule-delete studio.ecr-request-rule-secrets studio.ecr-request-rule-secrets-next
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Show the emulator's ECR pull through cache rules: list, create, update, validate, delete

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The emulator holds ECR pull through cache rules, and Studio has no screen for them: a rule an IaC tool made cannot be seen, and none can be made, changed, validated or deleted from Studio.

Reference: the AWS console's Amazon ECR screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 74 are: screens of the AWS area in `services/ecr/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 74 (logs under `.pm/issue-74/probe/` in the main checkout, outside git):

- `CreatePullThroughCacheRule` answers 200 for `public.ecr.aws` and `quay.io` without a credential and for `registry-1.docker.io` with a `credentialArn`; without one that registry is 400 `UnsupportedUpstreamRegistryException`, as is a registry URL it does not know; a prefix held is 400 `PullThroughCacheRuleAlreadyExistsException`; a prefix not of the form of one is 400 `InvalidParameterException`.
- `DescribePullThroughCacheRules` answers the rules, by `ecrRepositoryPrefixes` too (400 `PullThroughCacheRuleNotFoundException` for one not held), and takes `maxResults`.
- `ValidatePullThroughCacheRule` answers 200 with `isValid`; `UpdatePullThroughCacheRule` of a rule made without a credential is 400 `InvalidParameterException`; `DeletePullThroughCacheRule` answers the rule removed, and 400 a second time.
- All in `probe-3.short` 20 to 37. A pull through a rule, and a repository made by one, were not probed.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a pull through cache rule with any tool.
2. Open ECR in Studio.
3. No screen shows the rule.

## Expected
- The rules the emulator holds are listed with their prefix, upstream registry, credential ARN and creation time.
- A rule can be made, its credential changed where the emulator allows it, validated with the emulator's answer shown, and deleted; a refusal is shown with its reason.
- A credential's ARN is shown; no secret value is read or shown.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other ECR follow-ups of issue 74 hold.
