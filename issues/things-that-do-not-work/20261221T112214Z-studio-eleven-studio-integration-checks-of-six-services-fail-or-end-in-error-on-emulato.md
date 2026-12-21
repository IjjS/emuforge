Issue-Id: 808
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|integration-checks|fail-on-emulator-1.0.1347
Issue-Check-Ids: studio.iam-role-list-shows-what-the-emulator-holds, studio.iam-role-delete-removes-roles-from-the-emulator, studio.iam-request-list-roles-what-a-row-holds, studio.iam-request-delete-roles, studio.kinesis-request-list-stream-tags, studio.kinesis-request-list-consumer-tags, studio.events-request-edit-a-target, studio.route53-request-list-records-kinds, studio.ecr-request-create-repository-with-exclusions-and-no-filter, studio.ecr-request-put-tag-mutability-with-exclusions-and-no-filter, studio.cognito-users-made-outside-are-listed-and-found
Issue-Commit: f29931ec6bbb9e493e8e99f6782e2e8e7cf66ba1

# Eleven Studio integration checks of six services fail or end in error on emulator 1.0.1347

> Identified against commit `f29931ec6bbb9e493e8e99f6782e2e8e7cf66ba1`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Eleven Studio integration checks that passed against emulator 1.0.1046 fail (7) or end in `error` (4) against
1.0.1347. Nothing of Studio changed between the two runs; the emulator now refuses inputs it took before. They fall
in three groups, and each check has to be traced before it is touched:

- **The check's own Given is refused** (the resource it makes directly in the emulator): the four IAM checks make a
  role under the path `/aws-service-role`, now reserved; the two Kinesis checks give a tag with an empty key; the
  EventBridge check gives an input transformer whose paths map has an empty key; the Route 53 check makes a failover
  primary without a health check or `EvaluateTargetHealth`. For each, find whether Studio's screens can still meet the
  shape the Given stood for (a service-linked role, a tag without a key, such a record): if the emulator can no longer
  hold it, the scenario's line and what Studio does for that shape are to be settled, not only the Given.
- **Studio's own request is refused**: the two ECR checks call Studio's request functions and get
  `CreateRepository failed: other` and `PutImageTagMutability failed: other`. Find what the emulator answers now and
  whether Studio's request or its reading of the answer is at fault.
- **A browser check's line fails**: `studio.cognito-users-made-outside-are-listed-and-found`, 1 of 3 criteria lines.

A change of a confirmed check here is the pm's decision: propose it per check with its reason and ask before
changing an assertion. Issues 797 (Route 53) and 671 (EventBridge) are in flight and write to the same services'
check files; the Route 53 check's lines 232-236 are theirs to change (issue 797, PM decision 2026-12-21).

## Evidence

- `pm-check .` on `main` at `f29931ec`, by hand after `EVENT emulator-image refreshed 1.0.1046 -> 1.0.1347`
  (2026-12-21): NOT PASSED, step `integration`, emulator 1.0.1347 commit `1d9d03cee5bd50cb739089e342444d833cf4039b`.
  The same tree passed on 1.0.1046 (the whole checks of issues 77, 670 and 758, 2026-12-06).
- The run's log and record, kept on the PM's machine: `.pm/run/evidence/main-1.0.1347-check-integration-20261221T1850.log`,
  `.pm/run/evidence/main-1.0.1347-check-20261221T1850.json`.
- Failing lines of that log (1231-1445 and the stage lines above them):
  - IAM (4, `error`): `direct CreateRole … answered status 400 InvalidInput Paths beginning with '/aws-service-role' are reserved for AWS Service Linked Roles`.
  - Kinesis (2): `ValidationException: … Value '{=e, a=1, b=2}' at 'tags' failed to satisfy constraint: Map keys must satisfy constraint: [Member must have length less than or equal to 128, …`; the same for `'{=no-key}'`.
  - EventBridge: `direct PutTargets answered 400 {"__type":"ValidationException","message":"1 validation error detected: Value '{=$.detail}' at 'targets.1.member.inputTransformer.inputPathsMap' failed to satisfy …`.
  - Route 53: `InvalidChangeBatch: [RRSet with DNS name kf.….test., type A, SetIdentifier f1 cannot be a primary without EvaluateTargetHealth set to true or an associated health check …`.
  - ECR (2): `RequestError: CreateRepository failed: other.`, `RequestError: PutImageTagMutability failed: other.`
  - Cognito: `Error: 1 of 3 criteria lines failed:` (line 1056 and what follows it).

## Steps to Reproduce

With the machine's image at 1.0.1347: `pm-check <checkout> --checks <the ids of Issue-Check-Ids>`.

## Expected

Each of the eleven checks passes on the emulator of the run for the behavior its scenario names, or its scenario
is changed on the pm's decision with the reason; where Studio's request or reading is at fault, Studio is fixed.

## Out of scope

The engine checks that fail in the same run (issue 807). New screens of any service.
