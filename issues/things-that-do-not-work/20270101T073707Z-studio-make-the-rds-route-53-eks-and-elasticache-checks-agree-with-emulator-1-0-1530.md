Issue-Id: 910
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|rds-route53-eks-elasticache-checks|emulator-1.0.1530
Issue-Check-Ids: studio.eks-request-configured, studio.eks-request-create-composed, studio.elasticache-request-placed, studio.rds-recover-db-instance, studio.rds-request-cluster-snapshot-arns, studio.rds-request-cluster-snapshot-arns-next, studio.rds-request-db-cluster-events, studio.rds-request-db-cluster-events-next, studio.rds-request-db-final-snapshot, studio.rds-request-db-instance-events, studio.rds-request-db-instance-events-next, studio.rds-request-db-restore-ca, studio.rds-request-db-restore-certificates, studio.rds-request-db-restore-copy, studio.rds-request-db-restore-customer-ip, studio.rds-request-db-restore-iam, studio.rds-request-db-restore-key, studio.rds-request-db-restore-managed, studio.rds-request-db-restore-minimal, studio.rds-request-db-restore-multi, studio.rds-request-db-restore-network, studio.rds-request-db-restore-option, studio.rds-request-db-restore-options, studio.rds-request-db-restore-orderable, studio.rds-request-db-restore-orderable-next, studio.rds-request-db-restore-parameter, studio.rds-request-db-restore-placement, studio.rds-request-db-restore-protection, studio.rds-request-db-restore-public, studio.rds-request-db-restore-security, studio.rds-request-db-restore-subnet, studio.rds-request-db-restore-subnet-multi, studio.rds-request-db-restore-subnet-network, studio.rds-request-db-restore-subnet-security, studio.rds-request-db-restore-subnet-zone, studio.rds-request-db-restore-tags, studio.rds-request-db-restore-version, studio.rds-request-db-restore-zone, studio.rds-request-db-restore-zones, studio.rds-request-db-snapshot-delete, studio.rds-request-db-snapshot-pages, studio.rds-request-db-snapshot-pages-next, studio.rds-request-db-snapshot-source, studio.rds-request-db-snapshot-take, studio.rds-request-db-snapshot-take-tags, studio.rds-request-remove-resource-tag, studio.rds-request-resource-tags, studio.rds-request-save-resource-tag, studio.rds-request-subnet-group-delete, studio.route53-request-change-record-edit-keeps-health-check, studio.route53-request-health-changes, studio.route53-request-health-choices, studio.route53-request-list-records-kinds, studio.route53-request-record-loss, studio.route53-request-routing-changes
Issue-Commit: 0b298f6ec7a7a174d82ed93ec2db4e2df45fe167

# Make the RDS, Route 53, EKS and ElastiCache checks agree with emulator 1.0.1530

> Identified against commit `0b298f6ec7a7a174d82ed93ec2db4e2df45fe167`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The whole check of `main` on emulator 1.0.1530 (the machine's image moved from 1.0.1502 on 2027-01-01) fails 55
Studio checks that passed on 1.0.1502, in four groups.

- RDS, 46 checks: each ends `error` in its set-up, before its own subject, when the checks' support creates a DB
  instance (44) or a DB cluster (2) directly: `InvalidParameterValue Tag keys cannot start with the reserved prefix
  "rds:".` The emulator now refuses a tag key the support sends. Whether Studio's own RDS screens let a developer
  send such a key, and what they say when it is refused, is not known.
- Route 53, 6 checks: `InvalidInput: IPv4 address 192.0.2.1 is forbidden` (one with `192.0.2.14`). The emulator now
  refuses the documentation-range address the checks use, for a health check or a record. Whether Studio offers or
  suggests such an address is not known.
- EKS, 2 request checks (`studio.eks-request-configured`, `studio.eks-request-create-composed`): a list of
  principals now also holds `arn:aws:iam::000000000000:role/aws-service-role/eks.amazonaws.com/AWSServiceRoleForAmazonEKS`,
  which the emulator appears to create itself, where the check expects only `…:user/emulator`.
- ElastiCache, 1 request check (`studio.elasticache-request-placed`): two ports expected as `11222` come back as
  two different high ports (`41703`, `43915` in this run).

Every branch whose whole check takes these services fails on them until this is corrected.

## Evidence

- `pm-check .` on `main` at `0b298f6e`, 2027-01-01, emulator 1.0.1530 (`a2718093376b756d0e91eecbcd4176cc15068fc0`):
  `NOT PASSED`, step `integration`; every other step passed. The pm's copy of the step's log, not tracked:
  `.pm/run/evidence/main-1.0.1530-check-integration-20270101.log`.

```
studio: error   studio.rds-recover-db-instance  EnvError: environment: direct CreateDBInstance answered 400 InvalidParameterValue Tag keys cannot start with the reserved prefix "rds:".
studio: failed  studio.route53-request-health-choices (0.1s)  InvalidInput: IPv4 address 192.0.2.1 is forbidden
studio: failed  studio.eks-request-configured (0.6s)  Error: expect(received).toEqual(expected) // deep equality
studio: failed  studio.elasticache-request-placed (6.3s)  Error: expect(received).toEqual(expected) // deep equality
```

- The same checks passed in the whole check of `main` on 1.0.1502 (2026-12-29).
- The same run failed 23 more checks, of ECR and Firehose, which are issue #909's.

## Steps to Reproduce

With the machine's emulator image at 1.0.1530, run the listed checks, for example
`.pm/bin/pm-check <worktree> --checks studio.rds-recover-db-instance,studio.route53-request-health-choices,studio.eks-request-configured,studio.elasticache-request-placed`.

## Expected

Each listed check passes on emulator 1.0.1530 and still shows what its confirmed scenario asks. Where Studio is
right against the emulator and only the check's set-up or expectation is stale, the check is corrected (a confirmed
check changes only on the pm's decision); where Studio sends, offers or shows what the emulator now refuses or
answers differently, Studio is corrected.

## Out of scope

Other services' checks. New screens of these services. The ECR and Firehose checks of #909.
