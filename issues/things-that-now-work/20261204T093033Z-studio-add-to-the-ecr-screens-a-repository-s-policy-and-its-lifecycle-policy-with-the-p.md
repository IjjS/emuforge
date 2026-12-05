Issue-Id: 757
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ecr|repository-policy-lifecycle
Issue-Check-Ids: studio.ecr-repository-policy-made-outside-is-read-changed-and-deleted studio.ecr-lifecycle-policy-made-outside-is-read-and-previewed studio.ecr-edit-and-preview-lifecycle-policy studio.ecr-request-read-repository-policy studio.ecr-request-read-repository-policy-none studio.ecr-request-set-repository-policy studio.ecr-request-set-repository-policy-with-force studio.ecr-request-set-repository-policy-denied studio.ecr-request-delete-repository-policy studio.ecr-request-read-lifecycle-policy studio.ecr-request-read-lifecycle-policy-none studio.ecr-request-put-lifecycle-policy studio.ecr-request-delete-lifecycle-policy studio.ecr-request-start-preview-of-stored-policy studio.ecr-request-start-preview-of-text studio.ecr-request-read-preview-none studio.ecr-request-read-preview-running studio.ecr-request-read-preview-expire studio.ecr-request-read-preview-transition studio.ecr-request-read-preview-next-page studio.ecr-request-read-preview-by-tag-status
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Add to the ECR screens: a repository's policy and its lifecycle policy, with the preview

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The repository page of issue 74 shows a repository's settings, tags and images, but not its repository policy or its lifecycle policy. A developer checking that an IaC tool set the policy meant, or what a lifecycle rule would expire, has to leave Studio for the AWS CLI.

Reference: the AWS console's Amazon ECR screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 74 are: screens of the AWS area in `services/ecr/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 74 (logs under `.pm/issue-74/probe/` in the main checkout, outside git):

- `GetRepositoryPolicy` is 400 `RepositoryPolicyNotFoundException` while none is set and 200 with `policyText` once set; `SetRepositoryPolicy` stores a policy document and answers it reformatted, and refuses a text that is not JSON or not a policy with 400 `InvalidParameterException`; `DeleteRepositoryPolicy` answers the policy removed, and 400 `RepositoryPolicyNotFoundException` a second time (`probe-1.short` 96 to 105).
- `GetLifecyclePolicy` is 400 `LifecyclePolicyNotFoundException` while none is set; `PutLifecyclePolicy` stores the text, and refuses a text that is not JSON, an empty `rules` and a rule it does not accept with 400 `InvalidParameterException`; `StartLifecyclePolicyPreview` and `GetLifecyclePolicyPreview` answer 200; `DeleteLifecyclePolicy` answers the policy removed, and 400 a second time (`probe-1.short` 107 to 117).
- What a preview lists for a repository that holds images a rule matches was not probed.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a repository and set a repository policy and a lifecycle policy on it with any tool.
2. Open the repository's page in Studio.
3. Neither policy is shown, and nothing offers to set, change or delete one.

## Expected
- A repository's policy is shown as the emulator holds it, with its own state when none is set; it can be set, changed and deleted, and the emulator's refusal is shown with its reason.
- A repository's lifecycle policy is shown the same way and can be set, changed and deleted; a preview can be started and its result read.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other ECR follow-ups of issue 74 hold.
