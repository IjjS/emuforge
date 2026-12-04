Issue-Id: 74
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|ecr|repositories-list
Issue-Check-Ids: studio.ecr-repositories-made-outside-are-listed-and-read,studio.ecr-create-repository,studio.ecr-edit-repository,studio.ecr-delete-repository,studio.ecr-delete-image,studio.ecr-request-list-repositories,studio.ecr-request-list-repositories-next-page,studio.ecr-request-read-repository,studio.ecr-request-read-repository-not-held,studio.ecr-request-list-repository-tags,studio.ecr-request-delete-repository,studio.ecr-request-list-images,studio.ecr-request-list-images-by-tag-status,studio.ecr-request-list-images-next-page,studio.ecr-request-delete-image,studio.ecr-request-delete-image-not-held,studio.ecr-request-create-repository-with-defaults,studio.ecr-request-create-repository-with-every-option,studio.ecr-request-create-repository-with-exclusions-and-no-filter,studio.ecr-request-create-repository-with-the-emulators-key,studio.ecr-request-put-tag-mutability,studio.ecr-request-put-tag-mutability-with-filters,studio.ecr-request-put-tag-mutability-with-exclusions-and-no-filter,studio.ecr-request-put-scan-on-push,studio.ecr-request-tag-repository,studio.ecr-request-untag-repository
Issue-Commit: fe28fb4faecc4a824bf214f5b547ac759ca7f7aa

# Show the emulator's ECR repositories: the Repositories screen

> Identified against commit `fe28fb4faecc4a824bf214f5b547ac759ca7f7aa`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

`/aws/ecr` says "no screen yet". Amazon Elastic Container Registry is in Studio's list of services (`studio/src/providers/aws/services.ts`)
and the owner has captures of its console, so it gets its first screen: Repositories, the repositories the emulator holds,
whoever made them, with the list's own actions.

The screen is built to the AWS screen policy (`studio/AGENTS.md`) the way the S3 bucket list was (issue 56): a
`console` screen of the area with its entry in `screens.ts`, its reference spec under
`studio/references/console/ecr/`, its calls through the engine, and the states the policy names.

The private registry's repositories.

Before anything is designed, the requirement finds out what the emulator answers for this service: which of the
list's operations it implements, which it answers 501 for, and whether it knows the service at all. If the
emulator does not know the service, this issue is closed out with that evidence and nothing is built.

Scope: the one list. What a row's name leads to and what each action does while its own screen or dialog does
not exist yet is for the requirement to say, as issue 56 settled it for S3.

Reference: the AWS console's "Repositories" screen, for structure and vocabulary: the owner's captures under
`docs/aws-console/ecr/` in the main checkout (outside git; `03-repositories.png` and its neighbours) and the AWS user
guide. Nothing of the captures is copied into the repository.

## Evidence

```
$ grep -n "'/ecr'" studio/src/providers/aws/services.ts
```

lists the service, and `/aws/ecr` renders the area's "no screen yet" page. `studio/references/console/ecr/`
does not exist.

## Steps to Reproduce

1. Start EmuForge, create one of the service's repositories in the emulator with any tool, open `/aws/ecr`.
2. The page says there is no screen yet; nothing the emulator holds is shown.

## Expected

- `/aws/ecr` shows the emulator's repositories in a Cloudscape table that follows the console's list in structure and
  vocabulary, with only the parts the emulator has; each part left out is recorded in the screen's reference
  spec under `omitted` with its evidence.
- Resources made outside Studio appear; the list is read from the emulator through the engine each time it
  opens or is refreshed, never from a browser cache.
- Loading, empty, the emulator not reachable, and an operation the emulator answers 501 for each have their own
  state in EmuForge's own words, in Cloudscape's patterns for them.
- The local-emulator notice names this screen's resources and can be closed and brought back with its (i)
  control; the breadcrumbs read `EmuForge > AWS > ECR > Repositories`.
- The screen passes the structure score against its reference spec and the critique, seeded and empty.
- Integration checks run every state against a real emulator, and compare what the screen shows with what the
  emulator answers directly.
- Nothing is sent to real AWS; no key reaches the browser.

## Out of scope

- A resource's own page and the create, edit and delete flows: each is its own issue.
- Every other entry of the console's navigation for this service.
- Any other service.
