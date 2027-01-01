Issue-Id: 579
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|rds.snapshots|not-built
Issue-Check-Ids: studio.rds-recover-db-instance studio.rds-request-db-snapshot-pages studio.rds-request-db-snapshot-pages-next studio.rds-request-db-snapshot-source studio.rds-request-db-snapshot-take studio.rds-request-db-snapshot-take-tags studio.rds-request-db-snapshot-delete studio.rds-request-db-final-snapshot studio.rds-request-db-restore-minimal studio.rds-request-db-restore-subnet studio.rds-request-db-restore-security studio.rds-request-db-restore-zone studio.rds-request-db-restore-network studio.rds-request-db-restore-subnet-security studio.rds-request-db-restore-subnet-zone studio.rds-request-db-restore-subnet-network studio.rds-request-db-restore-subnet-multi studio.rds-request-db-restore-parameter studio.rds-request-db-restore-option studio.rds-request-db-restore-ca studio.rds-request-db-restore-key studio.rds-request-db-restore-tags studio.rds-request-db-restore-placement studio.rds-request-db-restore-multi studio.rds-request-db-restore-public studio.rds-request-db-restore-customer-ip studio.rds-request-db-restore-iam studio.rds-request-db-restore-protection studio.rds-request-db-restore-copy studio.rds-request-db-restore-managed studio.rds-request-db-restore-version studio.rds-request-db-restore-orderable studio.rds-request-db-restore-orderable-next studio.rds-request-db-restore-subnets studio.rds-request-db-restore-subnets-next studio.rds-request-db-restore-parameters studio.rds-request-db-restore-parameters-next studio.rds-request-db-restore-options studio.rds-request-db-restore-certificates studio.rds-request-db-restore-default-vpc studio.rds-request-db-restore-security-choices studio.rds-request-db-restore-security-name studio.rds-request-db-restore-zones studio.rds-request-db-restore-keys
Issue-Commit: 4fe827cf353b884942e2cae067a6fb063e5d2f0f

# Build RDS's DB snapshot screens: take one of a DB instance, restore it to a new instance, delete it

> Identified against commit `4fe827cf353b884942e2cae067a6fb063e5d2f0f`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

A developer cannot see, take, restore or delete a DB snapshot in Studio.

## Evidence

aws-emulator 1.0.533 (commit ec5f6fba), called directly while issue 573 was planned (its plan's probes 1 to 6; the requirement of issue 573, "What the emulator supports", "The rest answers"): `CreateDBSnapshot`, `DescribeDBSnapshots`, `RestoreDBInstanceFromDBSnapshot` and `DeleteDBSnapshot` answer; a snapshot restored to a new DB instance holds the rows the database had when it was taken, and not a row added after; `DeleteDBInstance` with `FinalDBSnapshotIdentifier` makes a manual snapshot of that name; the quota is 100 manual snapshots. The requirement of issue 573 lists this as task 5 of its task table, supported by the emulator and left out of that issue (PM decision of 2026-11-20: tasks 5 to 12 are filed at the close). The older issue 408 planned snapshots the old way; this issue takes its place for the task.

## Steps to Reproduce

1. Start a fresh emulator and Studio.
2. Open `/aws/rds`.
3. Look for the task: no screen or action offers it.

## Expected

- A list of the DB snapshots; take one of a DB instance, restore one to a new DB instance and delete one, each reaching the emulator.
- A DB instance deleted with a final snapshot leaves that snapshot in the list.

## Out of scope

- DB cluster snapshots (the cluster's actions, a task of their own).
- Read replicas, exports and shared snapshots.
