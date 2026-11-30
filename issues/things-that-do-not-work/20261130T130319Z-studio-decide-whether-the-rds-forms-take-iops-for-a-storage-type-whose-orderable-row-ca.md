Issue-Id: 745
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|rds.create-form|gp3-iops
Issue-Check-Ids:
Issue-Commit: ef126ca2a7da621976ab038a5bd2970704fec227

# Decide whether the RDS forms take IOPS for a storage type whose orderable row carries IOPS limits

> Identified against commit `ef126ca2a7da621976ab038a5bd2970704fec227`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Studio's RDS forms ask a number of IOPS for the storage types `io1` and `io2` alone: `requiresIops`
(`studio/src/providers/aws/area/services/rds/form.ts`) is true for those two names, whatever the emulator's
orderable rows say. On the pinned emulator (1.0.828) the row `DescribeOrderableDBInstanceOptions` gives for the
storage type `gp3` carries limits of IOPS (`MinIopsPerDbInstance`, `MaxIopsPerDbInstance`) as the rows of `io1` and
`io2` do, and Studio reads them into its row (`orderable.ts`), but the forms offer no IOPS field for `gp3`, so a
developer cannot choose the IOPS of a `gp3` instance from Studio. The reference is the same request sent straight
to aws-emulator: the row of `gp3` with its limits. Whether the emulator accepts `Iops` for `gp3` on
`CreateDBInstance` or `ModifyDBInstance` was not asked; that is the first thing to find out.

## Evidence
The request check `studio.rds-request-choices`, written first with "`requiresIops` is true exactly for the types
whose row carries limits of IOPS", failed on issue 740's branch at `ab233f520` with
`Error: requiresIops of gp3: true exactly when the emulator's row carries limits of IOPS` (the run's record,
`.pm/issue-740/focused-rds-1.log` of issue 740). The check now asserts "only for", which holds.

## Steps to Reproduce
1. Start a fresh emulator.
2. Send `DescribeOrderableDBInstanceOptions` with `Engine=postgres` directly; read the rows whose `StorageType` is
   `gp3`: they carry `MinIopsPerDbInstance` and `MaxIopsPerDbInstance`.
3. In Studio, open RDS, Create database, choose the storage type `gp3`: no IOPS field is shown.

## Expected
- It is decided, from what the emulator accepts, whether the create and modify forms take IOPS for a storage type
  whose row carries limits of IOPS.
- If they do: with `gp3` chosen, the form shows the IOPS field with the row's limits, and the `Iops` sent is the one
  the emulator then reports for the instance.
- If they do not: the reason is recorded, and nothing changes.

## Out of scope
The storage throughput of `gp3`. The request check `studio.rds-request-choices` as it stands.
