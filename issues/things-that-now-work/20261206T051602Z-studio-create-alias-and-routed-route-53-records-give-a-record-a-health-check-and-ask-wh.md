Issue-Id: 797
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53.records|alias-routing-test-answer
Issue-Check-Ids: studio.route53-change-routed-alias studio.route53-request-list-records-kinds studio.route53-request-target-choices studio.route53-request-target-records studio.route53-request-health-choices studio.route53-request-geo-choices studio.route53-request-cidr-choices studio.route53-request-location-choices studio.route53-request-routing-regions studio.route53-request-local-zone-groups studio.route53-request-alias-changes studio.route53-request-routed-aliases studio.route53-request-routing-changes studio.route53-request-geographic-changes studio.route53-request-cidr-changes studio.route53-request-health-changes studio.route53-request-record-loss studio.route53-request-test-dns-answer
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Create alias and routed Route 53 records, give a record a health check, and ask what a name answers

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A hosted zone's page (issue 77) lists every record the emulator holds, an alias or a routed one included, and deletes any of them. Its record dialog creates and edits only a record with a TTL and values: "Edit" is unavailable for an alias record and for a record with a routing policy, and "Create record" offers neither an alias target, a routing policy (weighted, latency, failover, geolocation, multivalue answer, geoproximity, CIDR) nor a health check. Nothing in Studio asks the emulator what a name answers (`TestDNSAnswer`), which is the only DNS answer the emulator gives: it serves no DNS.

Reference: the AWS console's Route 53 screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area in `services/route53/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- `ChangeResourceRecordSets` with an `AliasTarget` to a name of the same zone answers 200 with `EvaluateTargetHealth` true or false; a target the zone lacks is 400 `InvalidChangeBatch`, an alias with a TTL and values too is 400 `InvalidInput` (Part B, item 5, "Alias": `route53-probe-1b-5-records.log:763` to `:820`).
- Each routing member alone with a `SetIdentifier` answers 200: `Weight`, `Region`, `Failover`, `GeoLocation`, `MultiValueAnswer`, `GeoProximityLocation`, `CidrRoutingConfig`; a `SetIdentifier` with no routing member, a routing member without a `SetIdentifier`, and two routing members together are 400 `InvalidInput` (item 5, "Routing members": `:830` to `:996`).
- `HealthCheckId` of an existing check answers 200, on a routed and on a simple record; one that does not exist is 404 `NoSuchHealthCheck` (`:938`, `:947`, `:957`).
- `ListResourceRecordSets` returns each shape with its own members (item 5, "Every member of a returned set", `:1193`).
- `TestDNSAnswer` answers 200 with `Nameserver`, `RecordName`, `RecordType`, `RecordData`, `ResponseCode` and `Protocol`; NOERROR with the values for a simple, an alias, a wildcard and a weighted name, NXDOMAIN for a name the zone lacks, 404 `NoSuchHostedZone` for a zone that does not exist (item 7, `route53-probe-1b-7-testdns.log:1` to `:97`).
- The emulator serves no DNS (item 8).
- In Studio at this commit: `studio/src/providers/aws/area/services/route53/records-api.ts` (`editBlock`) and `components/record-actions.tsx` say why "Edit" is unavailable for these records.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a hosted zone and, outside Studio, a weighted record and an alias record in it.
2. Open the zone's page in Studio and choose each of the two records.
3. "Edit" is unavailable for both, "Create record" has no alias, routing or health check field, and no action asks what a name answers.

## Expected
- A record can be created and edited as an alias, with its target and "Evaluate target health".
- A record can be created and edited with one routing policy and its record ID, for each policy the emulator answers; a refusal is shown with the emulator's reason.
- A record can name a health check the emulator holds.
- A developer can ask what a name and type of the zone answer and reads the response code and the values; no sentence says the name resolves outside the emulator.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
The health checks' own screens (their follow-up). Several records changed in one batch. Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
