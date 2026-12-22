Issue-Id: 827
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|elasticache.replication-groups|screens
Issue-Check-Ids:
Issue-Commit: ef1323060fec4967808752d13ffb16e5313915f6

# Manage ElastiCache replication groups and members

> Identified against commit `ef1323060fec4967808752d13ffb16e5313915f6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

ElastiCache follow-up 1 of 10 from #167. Studio lacks a workflow for Replication groups. The reference is the local emulator's ElastiCache Query API.

## Evidence

In #167 probes against aws-emulator 1.0.1352, CreateReplicationGroup returned 200 and the group appeared in DescribeReplicationGroups. Studio's ElastiCache screens in `studio/src/providers/aws/area/services/elasticache/screens.ts` cover cache clusters only.

## Steps to Reproduce

1. Start a fresh local emulator and call DescribeReplicationGroups without filters through the local engine.
2. Open ElastiCache in Studio and look for Replication groups.
3. Observe that Studio has no screen for this task.

## Expected

- Lists and detail pages reflect DescribeReplicationGroups, including resources made outside Studio. Users can create resources through CreateReplicationGroup and manage tags where supported.
- Manage replication groups and their members. ModifyReplicationGroup, DeleteReplicationGroup including final snapshot, IncreaseReplicaCount, DecreaseReplicaCount, ModifyReplicationGroupShardConfiguration and TestFailover. Include migration status and actions where observable. StartMigration accepted for a failover group, TestMigration refused for state or configuration and CompleteMigration refused without migrating state. No completed migration established.
- Verify supported actions against fresh local reads. Show refusals and unavailable operations distinctly. Confirm destructive actions against the named local target.

## Out of scope

Other ElastiCache workflows, changes to other services, real AWS requests and data-plane verification.
