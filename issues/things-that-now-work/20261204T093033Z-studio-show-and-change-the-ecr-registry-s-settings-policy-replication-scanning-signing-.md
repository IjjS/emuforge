Issue-Id: 761
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ecr|registry-settings
Issue-Check-Ids: studio.ecr-registry-inspect studio.ecr-registry-create-policy studio.ecr-registry-edit-policy studio.ecr-registry-delete-policy studio.ecr-exclusions-list studio.ecr-exclusions-register studio.ecr-exclusions-remove studio.ecr-request-registry-policy-read studio.ecr-request-registry-policy-absent studio.ecr-request-registry-policy-put studio.ecr-request-registry-policy-replace studio.ecr-request-registry-policy-refusal studio.ecr-request-registry-policy-delete studio.ecr-request-registry-policy-gone studio.ecr-request-registry-replication-read studio.ecr-request-registry-replication-regions studio.ecr-request-registry-replication-single studio.ecr-request-registry-replication-filtered studio.ecr-request-registry-replication-no-destinations studio.ecr-request-registry-replication-clear studio.ecr-request-registry-replication-refusal studio.ecr-request-registry-scanning-read studio.ecr-request-registry-scanning-enhanced studio.ecr-request-registry-scanning-basic studio.ecr-request-registry-scanning-rules studio.ecr-request-registry-scanning-clear studio.ecr-request-registry-scanning-refusal studio.ecr-request-registry-signing-read studio.ecr-request-registry-signing-absent studio.ecr-request-registry-signing-empty studio.ecr-request-registry-signing-profiles studio.ecr-request-registry-signing-profiles-next studio.ecr-request-registry-signing-single studio.ecr-request-registry-signing-filtered studio.ecr-request-registry-signing-clear studio.ecr-request-registry-signing-refusal studio.ecr-request-registry-signing-delete studio.ecr-request-registry-signing-gone studio.ecr-request-registry-account-basic studio.ecr-request-registry-account-scope studio.ecr-request-registry-account-scope-changed studio.ecr-request-registry-account-blob studio.ecr-request-registry-account-upgrade studio.ecr-request-registry-account-enable studio.ecr-request-registry-account-disable studio.ecr-request-exclusions-first studio.ecr-request-exclusions-next studio.ecr-request-exclusions-roles studio.ecr-request-exclusions-roles-next studio.ecr-request-exclusions-users studio.ecr-request-exclusions-users-next studio.ecr-request-exclusions-register-user studio.ecr-request-exclusions-register-role studio.ecr-request-exclusions-duplicate studio.ecr-request-exclusions-remove studio.ecr-request-exclusions-gone
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Show and change the ECR registry's settings: policy, replication, scanning, signing, account settings

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The emulator holds settings of the ECR registry itself, and Studio shows none of them: the registry policy, the replication configuration, the registry's scanning configuration, the signing configuration, the account settings and the pull time update exclusions.

Reference: the AWS console's Amazon ECR screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 74 are: screens of the AWS area in `services/ecr/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 74 (logs under `.pm/issue-74/probe/` in the main checkout, outside git):

- Registry policy: `PutRegistryPolicy` stores a policy and refuses a text that is not one with 400 `InvalidParameterException`; `GetRegistryPolicy` is 400 `RegistryPolicyNotFoundException` when none is set; `DeleteRegistryPolicy` answers the policy removed (`probe-3.short` 1 to 6).
- Replication: `PutReplicationConfiguration` stores rules and an empty list, and refuses one rule with 400 `InvalidParameterException`; `DescribeRegistry` reads them back (7 to 12).
- Scanning: `PutRegistryScanningConfiguration` stores `ENHANCED` and `BASIC` with rules, and refuses another scan type; `GetRegistryScanningConfiguration` reads it back (13 to 19).
- Account settings: `GetAccountSetting` answers `BASIC_SCAN_TYPE_VERSION`, `REGISTRY_POLICY_SCOPE` and `BLOB_MOUNTING` and refuses another name; `PutAccountSetting` stores a value and refuses one it does not know (54 to 62).
- Signing and exclusions: `PutSigningConfiguration`, `GetSigningConfiguration`, `DeleteSigningConfiguration`, `RegisterPullTimeUpdateExclusion`, `ListPullTimeUpdateExclusions` and `DeregisterPullTimeUpdateExclusion` answer 200; a principal that is no ARN is 400 (63 to 71).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; set a registry policy and a replication rule with any tool.
2. Open ECR in Studio.
3. No screen shows either.

## Expected
- Each of the registry's settings the emulator answers is shown as the emulator holds it, with its own state when it is not set.
- Each can be changed or removed where the emulator has the operation; a refusal is shown with its reason.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other ECR follow-ups of issue 74 hold. `GetAuthorizationToken`: a token is a credential no screen holds.
