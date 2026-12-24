Issue-Id: 125
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|cloudfront|service-screens
Issue-Check-Ids: studio.cloudfront-inspect studio.cloudfront-create studio.cloudfront-edit studio.cloudfront-delete studio.cloudfront-invalidate studio.cloudfront-request-distributions studio.cloudfront-request-distribution studio.cloudfront-request-missing studio.cloudfront-request-config studio.cloudfront-request-config-gone studio.cloudfront-request-create studio.cloudfront-request-legacy studio.cloudfront-request-rich studio.cloudfront-request-tagged studio.cloudfront-request-create-refusal studio.cloudfront-request-tagged-refusal studio.cloudfront-request-retain studio.cloudfront-request-replace studio.cloudfront-request-clear studio.cloudfront-request-stale studio.cloudfront-request-delete studio.cloudfront-request-delete-stale studio.cloudfront-request-tags studio.cloudfront-request-tag studio.cloudfront-request-retag studio.cloudfront-request-untag studio.cloudfront-request-monitoring-absent studio.cloudfront-request-monitoring studio.cloudfront-request-monitoring-add studio.cloudfront-request-monitoring-disabled studio.cloudfront-request-monitoring-conflict studio.cloudfront-request-monitoring-remove studio.cloudfront-request-alias studio.cloudfront-request-batches studio.cloudfront-request-batches-gone studio.cloudfront-request-batch studio.cloudfront-request-batch-missing studio.cloudfront-request-invalidate studio.cloudfront-request-invalidate-many studio.cloudfront-request-invalidate-gone studio.cloudfront-request-tag-gone studio.cloudfront-request-monitoring-gone studio.cloudfront-request-choices-buckets studio.cloudfront-request-choices-acm studio.cloudfront-request-choices-iam studio.cloudfront-request-choices-functions studio.cloudfront-request-choices-versions studio.cloudfront-request-choices-identities studio.cloudfront-request-choices-controls studio.cloudfront-request-choices-vpc studio.cloudfront-request-choices-keys studio.cloudfront-request-choices-live studio.cloudfront-request-choices-encryption studio.cloudfront-request-choices-logs studio.cloudfront-request-choices-deployment studio.cloudfront-request-choices-connections studio.cloudfront-request-choices-trust studio.cloudfront-request-choices-cache-managed studio.cloudfront-request-choices-cache-custom studio.cloudfront-request-choices-origin-request-managed studio.cloudfront-request-choices-origin-request-custom studio.cloudfront-request-choices-response-headers-managed studio.cloudfront-request-choices-response-headers-custom
Issue-Commit: a90c718db39c8be1555ceb5aa4d341463e7341fb

# Build the CloudFront screens: list, detail, create, update and delete of what the emulator holds

> Identified against commit `a90c718db39c8be1555ceb5aa4d341463e7341fb`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio has no screen for CloudFront (console id `cloudfront`), and the service is not in Studio's list of services (`studio/src/providers/aws/services.ts`). The owner has captures of its console.

The owner's decision (2026-11-17): every service the emulator supports gets its screens, and an issue covers the
service whole, not one list. Scope: every part of the service's console that shows or changes resources the
emulator holds: the lists, a resource's own page, create, update, delete, and the service's own actions on a
resource. The service is added to Studio's list with the label rule that file states, once the requirement has shown that the emulator holds resources for it.

The screens are built to the AWS screen policy (`studio/AGENTS.md`) the way the S3 bucket list was (issue 56):
`console` screens of the area with their entries in `screens.ts`, a reference spec per screen under
`studio/references/console/<service>/`, calls through the engine, and the states the policy names.

Before anything is designed, the requirement finds out what the emulator answers for this service. The emulator
accepts the API of every service that has a model and answers HTTP 501 `NotImplemented` for an operation it
does not implement, so "supported" is decided per operation, against the emulator the checks run on:

- If the emulator implements none of the service's list operations, or the console entry is not a service with
  resources of its own (an account, billing, marketing or tool page), the issue is closed out with that evidence
  and nothing is built.
- A part of the console whose operations answer 501 is left out and recorded under `omitted` in the reference
  spec; an action the emulator answers 501 for on a resource it does hold stays, as the policy says.

The breakdown starts with the main resource's list, then its own page, create, update and delete, then the next
resource. A service too large to finish as one issue is cut by the plan: this issue keeps the main resources,
and the plan files each further group of resources as its own issue file, in the order they should land.

Reference: the AWS console of this service, for structure and vocabulary: the owner's captures under
`docs/aws-console/cloudfront/` in the main checkout (outside git; 28 captures) and the AWS user guide. The captures
show the console's navigation and lists; where no capture exists for a page (a create form, a resource's own
page), the user guide and the API's model give its fields. Nothing of the captures is copied into the repository.

## Evidence

`studio/src/providers/aws/services.ts` has no entry for the service; `docs/aws-console/cloudfront/` holds 28 captures of its console.

## Steps to Reproduce

1. Start EmuForge, create one of the service's resources in the emulator with any tool, open the service in the
   AWS area.
2. No screen shows it, and nothing in Studio can create, change or delete it.

## Expected

- Each resource the emulator holds for this service has a list in a Cloudscape table that follows the console's
  in structure and vocabulary, a page of its own, and create, update and delete where the emulator implements
  them, each confirmed against what the emulator then answers directly.
- Resources made outside Studio appear; everything is read from the emulator through the engine each time a
  screen opens or is refreshed, never from a browser cache.
- A destructive action asks for confirmation the way the console does, and says it acts on the local emulator.
- Loading, empty, the emulator not reachable, a refused request and an operation the emulator answers 501 for
  each have their own state in EmuForge's own words, in Cloudscape's patterns for them.
- The local-emulator notice names each screen's resources and can be closed and brought back with its (i)
  control; the breadcrumbs start `EmuForge > AWS > <service>`.
- Each screen passes the structure score against its reference spec and the critique, seeded and empty.
- Integration checks run every state and every action against a real emulator.
- Nothing is sent to real AWS; no key reaches the browser; a secret value is shown only when the user asks for it.

## Out of scope

- Any other service.
- Parts of the console the emulator does not implement.
