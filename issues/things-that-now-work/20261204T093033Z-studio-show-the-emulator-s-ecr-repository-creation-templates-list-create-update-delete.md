Issue-Id: 760
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ecr|repository-creation-templates
Issue-Check-Ids: studio.ecr-templates-list-external studio.ecr-templates-create studio.ecr-templates-edit studio.ecr-templates-delete studio.ecr-request-template-list studio.ecr-request-template-next studio.ecr-request-template-read studio.ecr-request-template-read-minimal studio.ecr-request-template-read-missing studio.ecr-request-template-read-mismatch studio.ecr-request-template-keys studio.ecr-request-template-create-minimal studio.ecr-request-template-create-single studio.ecr-request-template-create-applications studio.ecr-request-template-create-description studio.ecr-request-template-create-immutable studio.ecr-request-template-create-mutablefilters studio.ecr-request-template-create-immutablefilters studio.ecr-request-template-create-kms studio.ecr-request-template-create-key studio.ecr-request-template-create-tags studio.ecr-request-template-create-repository studio.ecr-request-template-create-lifecycle studio.ecr-request-template-create-role studio.ecr-request-template-create-combined studio.ecr-request-template-create-duplicate studio.ecr-request-template-update-description studio.ecr-request-template-update-applications studio.ecr-request-template-update-tags studio.ecr-request-template-update-repository studio.ecr-request-template-update-lifecycle studio.ecr-request-template-update-role studio.ecr-request-template-update-aes studio.ecr-request-template-update-key studio.ecr-request-template-update-kms studio.ecr-request-template-update-plain studio.ecr-request-template-update-exclusion studio.ecr-request-template-update-filters studio.ecr-request-template-update-filters-add studio.ecr-request-template-update-filters-plain studio.ecr-request-template-update-plain-pair studio.ecr-request-template-update-exclusion-pair studio.ecr-request-template-update-combined studio.ecr-request-template-clear-description studio.ecr-request-template-clear-applications studio.ecr-request-template-clear-tags studio.ecr-request-template-clear-role studio.ecr-request-template-clear-repository studio.ecr-request-template-clear-lifecycle studio.ecr-request-template-update-missing studio.ecr-request-template-delete studio.ecr-request-template-delete-missing
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Show the emulator's ECR repository creation templates: list, create, update, delete

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The emulator holds ECR repository creation templates, and Studio has no screen for them: a template an IaC tool made cannot be seen, and none can be made, changed or deleted from Studio.

Reference: the AWS console's Amazon ECR screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 74 are: screens of the AWS area in `services/ecr/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 74 (logs under `.pm/issue-74/probe/` in the main checkout, outside git):

- `CreateRepositoryCreationTemplate` answers 200 for a prefix and for `ROOT`, with `appliedFor` of `PULL_THROUGH_CACHE`, `REPLICATION`, `CREATE_ON_PUSH` or empty, with tag mutability and resource tags; a prefix held is 400 `TemplateAlreadyExistsException`, another `appliedFor` value 400 `InvalidParameterException`.
- `DescribeRepositoryCreationTemplates` answers the templates, by `prefixes` too (an empty list for one not held), and takes `maxResults`.
- `UpdateRepositoryCreationTemplate` answers the template changed and 400 `TemplateNotFoundException` for one not held; `DeleteRepositoryCreationTemplate` answers the template removed, and 400 a second time.
- All in `probe-3.short` 38 to 53. A repository made through a template was not probed.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a repository creation template with any tool.
2. Open ECR in Studio.
3. No screen shows the template.

## Expected
- The templates the emulator holds are listed, and one can be read: its prefix, description, what it is applied for, and the repository settings it carries.
- A template can be made, changed and deleted; a refusal is shown with its reason.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other ECR follow-ups of issue 74 hold.
