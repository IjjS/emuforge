Issue-Id: 800
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53.zone|dnssec-query-logging-features
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Show and change a Route 53 hosted zone's DNSSEC signing, query logging and accelerated recovery

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A hosted zone's page (issue 77) shows nothing of the zone's DNSSEC signing, its query logging configuration or its accelerated recovery, and changes none of them. The entry "Query logging configs" (`services/route53/entries.ts`) has no screen. The emulator holds all three.

Reference: the AWS console's Route 53 screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area in `services/route53/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- `GetDNSSEC` answers 200 with `ServeSignature` and the zone's key signing keys (Part B, item 10, `route53-probe-1b-10-dnssec-logging.log:1`, `:26`).
- `CreateKeySigningKey` with a KMS key the emulator holds answers 201 with the key's members; a KMS key that does not exist is 400 `InvalidKMSArn` (`:17`, `:84`). `EnableHostedZoneDNSSEC` answers 200 and `GetDNSSEC` then says SIGNING; without an ACTIVE key it is 400 `KeySigningKeyWithActiveStatusNotFound` (`:34`, `:42`, `:66`). `DisableHostedZoneDNSSEC`, `DeactivateKeySigningKey` and `DeleteKeySigningKey` answer 200 (`:94`, `:102`, `:110`); `ActivateKeySigningKey` answers 200 (Part A, `route53-probe-1a-route53.log:528`).
- `CreateQueryLoggingConfig` with a log group the emulator holds answers 201; the same zone again is 409 `QueryLoggingConfigAlreadyExists`, a log group that does not exist 404 `NoSuchCloudWatchLogsLogGroup`, a private zone 400 `InvalidInput` (`:118` to `:147`). `ListQueryLoggingConfigs` answers 200, for one zone or all (`:157`, `:173`); `GetQueryLoggingConfig` and `DeleteQueryLoggingConfig` answer 200 (Part A, `:376`, `:579`).
- `UpdateHostedZoneFeatures` with `EnableAcceleratedRecovery` answers 200, and `GetHostedZone` then shows `Features.AcceleratedRecoveryStatus` ENABLING or DISABLING; the same value again and a private zone are 400 `InvalidInput` (Part B, item 4, `route53-probe-1b-4-update-delete.log:139` to `:191`).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a public hosted zone and, outside Studio, a query logging configuration for it.
2. Open the zone's page in Studio and `/aws/route53/query-logging-configs`.
3. The zone's page shows neither the configuration, DNSSEC nor accelerated recovery; the entry's page says "Studio has no screen for this yet."

## Expected
- A zone's page shows whether the zone is signed and its key signing keys; a key can be created with a KMS key the emulator holds, activated, deactivated and deleted, and signing enabled and disabled; a refusal is shown with its reason.
- A public zone's query logging configuration is shown, made with a log group the emulator holds, and deleted; the entry "Query logging configs" lists them or names where they are shown.
- A public zone's accelerated recovery is shown with its status and turned on and off.
- No sentence says a query was logged or an answer signed: the emulator serves no DNS.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
The KMS and CloudWatch Logs screens. Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
