Issue-Id: 166
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|eks|service-screens
Issue-Check-Ids: studio.eks-list studio.eks-create studio.eks-edit studio.eks-change-version studio.eks-delete studio.eks-request-list studio.eks-request-detail studio.eks-request-connector studio.eks-request-missing studio.eks-request-versions studio.eks-request-default studio.eks-request-selected studio.eks-request-roles studio.eks-request-trusted studio.eks-request-vpcs studio.eks-request-subnets studio.eks-request-groups studio.eks-request-group-search studio.eks-request-keys studio.eks-request-outposts studio.eks-request-types studio.eks-request-type-search studio.eks-request-placement studio.eks-request-minimal studio.eks-request-configured studio.eks-request-compute studio.eks-request-off studio.eks-request-auto studio.eks-request-outpost-minimal studio.eks-request-outpost-full studio.eks-request-duplicate studio.eks-request-register studio.eks-request-register-tags studio.eks-request-register-refused studio.eks-request-deregister studio.eks-request-delete studio.eks-request-protected studio.eks-request-tags studio.eks-request-connector-tags studio.eks-request-put studio.eks-request-remove studio.eks-request-connector-put studio.eks-request-connector-remove studio.eks-request-encrypt studio.eks-request-encrypted studio.eks-request-updates studio.eks-request-update studio.eks-request-update-missing studio.eks-request-insights studio.eks-request-insight studio.eks-request-insight-missing studio.eks-request-refresh-missing studio.eks-request-refresh studio.eks-request-refresh-state studio.eks-request-upgrade studio.eks-request-rollback studio.eks-request-force studio.eks-request-blocked-version studio.eks-request-cancel studio.eks-request-settled studio.eks-request-edit-subnets studio.eks-request-edit-groups studio.eks-request-edit-clear-groups studio.eks-request-edit-private studio.eks-request-edit-public studio.eks-request-edit-cidrs studio.eks-request-edit-clear-cidrs studio.eks-request-edit-egress studio.eks-request-edit-logs studio.eks-request-edit-logs-off studio.eks-request-edit-auth studio.eks-request-edit-auth-api studio.eks-request-edit-support studio.eks-request-edit-zonal studio.eks-request-edit-protect studio.eks-request-edit-remote studio.eks-request-edit-remote-clear studio.eks-request-edit-tier studio.eks-request-edit-tier-standard studio.eks-request-edit-auto studio.eks-request-edit-auto-off studio.eks-request-edit-pair studio.eks-request-edit-pools studio.eks-request-edit-role studio.eks-request-edit-gateway studio.eks-request-edit-ttl studio.eks-request-edit-ports studio.eks-request-edit-scoring studio.eks-request-edit-resources studio.eks-request-edit-threshold studio.eks-request-edit-period studio.eks-request-edit-combined studio.eks-request-create-gateway studio.eks-request-create-composed studio.eks-request-system-create studio.eks-request-system-put studio.eks-request-edit-remote-refused studio.eks-request-configured-refused studio.eks-request-edit-combined-refused
Issue-Commit: a90c718db39c8be1555ceb5aa4d341463e7341fb

# Build the Elastic Kubernetes Service screens: list, detail, create, update and delete of what the emulator holds

> Identified against commit `a90c718db39c8be1555ceb5aa4d341463e7341fb`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio has no screen for Elastic Kubernetes Service (console id `eks`), and the service is not in Studio's list of services (`studio/src/providers/aws/services.ts`). The owner has captures of its console.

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
`docs/aws-console/eks/` in the main checkout (outside git; 7 captures) and the AWS user guide. The captures
show the console's navigation and lists; where no capture exists for a page (a create form, a resource's own
page), the user guide and the API's model give its fields. Nothing of the captures is copied into the repository.

## Evidence

`studio/src/providers/aws/services.ts` has no entry for the service; `docs/aws-console/eks/` holds 7 captures of its console.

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
