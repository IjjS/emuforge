Issue-Id: 834
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|elasticache.global-replication-groups|screens
Issue-Check-Ids:
Issue-Commit: ef1323060fec4967808752d13ffb16e5313915f6

# Manage ElastiCache global replication groups

> Identified against commit `ef1323060fec4967808752d13ffb16e5313915f6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

ElastiCache follow-up 8 of 10 from #167. Studio lacks a workflow for Global replication groups. The reference is the local emulator's ElastiCache Query API.

## Evidence

In #167 probes against aws-emulator 1.0.1352, CreateGlobalReplicationGroup returned 200 and stored suffix gds as ldgnf-gds. Studio's ElastiCache screens in `studio/src/providers/aws/area/services/elasticache/screens.ts` cover cache clusters only.

## Steps to Reproduce

1. Start a fresh local emulator and call DescribeGlobalReplicationGroups without filters through the local engine.
2. Open ElastiCache in Studio and look for Global replication groups.
3. Observe that Studio has no screen for this task.

## Expected

- Lists and detail pages reflect DescribeGlobalReplicationGroups, including resources made outside Studio. Users can create resources through CreateGlobalReplicationGroup and manage tags where supported.
- Manage global replication groups. ModifyGlobalReplicationGroup, IncreaseNodeGroupsInGlobalReplicationGroup, DecreaseNodeGroupsInGlobalReplicationGroup, RebalanceSlotsInGlobalReplicationGroup. Recheck FailoverGlobalReplicationGroup, DisassociateGlobalReplicationGroup and DeleteGlobalReplicationGroup under valid membership conditions, only refusals observed.
- Verify supported actions against fresh local reads. Show refusals and unavailable operations distinctly. Confirm destructive actions against the named local target.

## Out of scope

Other ElastiCache workflows, changes to other services, real AWS requests and data-plane verification.
