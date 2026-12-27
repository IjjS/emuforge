Issue-Id: 176
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|firehose|service-screens
Issue-Check-Ids: studio.firehose-inspect studio.firehose-create studio.firehose-send studio.firehose-edit studio.firehose-delete studio.firehose-request-list-all studio.firehose-request-list-all-next studio.firehose-request-list-filtered studio.firehose-request-list-filtered-next studio.firehose-request-describe studio.firehose-request-describe-missing studio.firehose-request-create-direct studio.firehose-request-create-s3-options studio.firehose-request-create-partition studio.firehose-request-create-parquet studio.firehose-request-create-orc studio.firehose-request-create-processors studio.firehose-request-create-processors-lambda studio.firehose-request-create-processors-parameters studio.firehose-request-create-kinesis studio.firehose-request-create-kinesis-encrypted studio.firehose-request-create-msk studio.firehose-request-create-msk-timestamp studio.firehose-request-create-database studio.firehose-request-create-redshift studio.firehose-request-create-elasticsearch studio.firehose-request-create-elasticsearch-endpoint studio.firehose-request-create-elasticsearch-both studio.firehose-request-create-opensearch studio.firehose-request-create-opensearch-endpoint studio.firehose-request-create-opensearch-both studio.firehose-request-create-serverless studio.firehose-request-create-splunk studio.firehose-request-create-splunk-secret studio.firehose-request-create-http studio.firehose-request-create-http-key studio.firehose-request-create-snowflake studio.firehose-request-create-iceberg studio.firehose-request-update-s3 studio.firehose-request-update-s3-settings studio.firehose-request-update-backup studio.firehose-request-update-backup-member studio.firehose-request-update-partition studio.firehose-request-update-conversion studio.firehose-request-update-conversion-orc studio.firehose-request-update-conversion-disable studio.firehose-request-update-processing studio.firehose-request-update-processing-disable studio.firehose-request-update-redshift studio.firehose-request-update-redshift-backup studio.firehose-request-update-redshift-backup-member studio.firehose-request-update-redshift-common studio.firehose-request-update-elasticsearch studio.firehose-request-update-elasticsearch-common studio.firehose-request-update-opensearch studio.firehose-request-update-opensearch-common studio.firehose-request-update-serverless studio.firehose-request-update-serverless-common studio.firehose-request-update-splunk studio.firehose-request-update-splunk-common studio.firehose-request-update-http-options studio.firehose-request-update-http-options-attributes studio.firehose-request-update-http-options-backup studio.firehose-request-update-http-common studio.firehose-request-update-http-replace studio.firehose-request-update-http-replace-omit studio.firehose-request-update-snowflake studio.firehose-request-update-snowflake-common studio.firehose-request-update-iceberg studio.firehose-request-update-iceberg-common studio.firehose-request-update-iceberg-logs studio.firehose-request-update-iceberg-logs-disable studio.firehose-request-duplicate studio.firehose-request-invalid-create studio.firehose-request-stale studio.firehose-request-invalid-edit studio.firehose-request-invalid-edit-id studio.firehose-request-tags studio.firehose-request-tags-next studio.firehose-request-save-tags studio.firehose-request-remove-tags studio.firehose-request-start studio.firehose-request-start-customer studio.firehose-request-start-refused studio.firehose-request-stop studio.firehose-request-stop-refused studio.firehose-request-delete studio.firehose-request-put studio.firehose-request-batch studio.firehose-request-delimiter studio.firehose-request-gone-update-destination studio.firehose-request-gone-list-tags-for-delivery-stream studio.firehose-request-gone-tag-delivery-stream studio.firehose-request-gone-untag-delivery-stream studio.firehose-request-gone-start-delivery-stream-encryption studio.firehose-request-gone-stop-delivery-stream-encryption studio.firehose-request-gone-delete-delivery-stream studio.firehose-request-gone-put-record studio.firehose-request-gone-put-record-batch studio.firehose-request-choice-roles studio.firehose-request-choice-roles-next studio.firehose-request-choice-buckets studio.firehose-request-choice-buckets-next studio.firehose-request-choice-keys studio.firehose-request-choice-keys-s3 studio.firehose-request-choice-functions studio.firehose-request-choice-streams studio.firehose-request-choice-groups studio.firehose-request-choice-groups-next studio.firehose-request-choice-groups-filtered studio.firehose-request-choice-groups-filtered-next studio.firehose-request-choice-log-streams studio.firehose-request-choice-log-streams-next studio.firehose-request-choice-log-streams-filtered studio.firehose-request-choice-log-streams-filtered-next studio.firehose-request-choice-secrets studio.firehose-request-choice-secrets-next studio.firehose-request-choice-regions studio.firehose-request-choice-services studio.firehose-request-choice-services-next studio.firehose-request-choice-catalogs studio.firehose-request-choice-databases studio.firehose-request-choice-databases-next studio.firehose-request-choice-databases-catalog studio.firehose-request-choice-databases-catalog-next studio.firehose-request-choice-tables studio.firehose-request-choice-tables-next studio.firehose-request-choice-tables-catalog studio.firehose-request-choice-tables-catalog-next studio.firehose-request-choice-versions studio.firehose-request-choice-versions-next studio.firehose-request-choice-versions-catalog studio.firehose-request-choice-versions-catalog-next studio.firehose-request-choice-table-gone studio.firehose-request-choice-clusters studio.firehose-request-choice-topics studio.firehose-request-choice-topics-next studio.firehose-request-choice-topics-refused studio.firehose-request-choice-redshift studio.firehose-request-choice-es-list studio.firehose-request-choice-es-domain studio.firehose-request-choice-os-list studio.firehose-request-choice-os-domain studio.firehose-request-choice-collections studio.firehose-request-choice-collection-endpoints studio.firehose-request-choice-version-gone studio.firehose-request-choice-es-gone studio.firehose-request-choice-os-gone studio.firehose-request-choice-functions-next studio.firehose-request-choice-keys-next studio.firehose-request-choice-keys-s3-next studio.firehose-request-choice-clusters-next studio.firehose-request-choice-collections-next studio.firehose-request-choice-streams-next
Issue-Commit: a90c718db39c8be1555ceb5aa4d341463e7341fb

# Build the Amazon Data Firehose screens: list, detail, create, update and delete of what the emulator holds

> Identified against commit `a90c718db39c8be1555ceb5aa4d341463e7341fb`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio has no screen for Amazon Data Firehose (console id `firehose`), and the service is not in Studio's list of services (`studio/src/providers/aws/services.ts`). The owner has captures of its console.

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
`docs/aws-console/firehose/` in the main checkout (outside git; 3 captures) and the AWS user guide. The captures
show the console's navigation and lists; where no capture exists for a page (a create form, a resource's own
page), the user guide and the API's model give its fields. Nothing of the captures is copied into the repository.

## Evidence

`studio/src/providers/aws/services.ts` has no entry for the service; `docs/aws-console/firehose/` holds 3 captures of its console.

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
