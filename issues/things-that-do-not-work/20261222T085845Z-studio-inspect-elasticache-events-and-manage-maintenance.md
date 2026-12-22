Issue-Id: 835
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|elasticache.maintenance|screens
Issue-Check-Ids:
Issue-Commit: ef1323060fec4967808752d13ffb16e5313915f6

# Inspect ElastiCache events and manage maintenance

> Identified against commit `ef1323060fec4967808752d13ffb16e5313915f6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

ElastiCache follow-up 9 of 10 from #167. Studio lacks a workflow for events and maintenance for a cache cluster. The reference is the local emulator's ElastiCache Query API.

## Evidence

In #167 probes against aws-emulator 1.0.1352, DescribeEvents returned 200 and BatchApplyUpdateAction returned waiting-to-start for a cluster. Studio's ElastiCache screens in `studio/src/providers/aws/area/services/elasticache/screens.ts` cover cache clusters only.

## Steps to Reproduce

1. Start a fresh local emulator and call DescribeEvents and DescribeServiceUpdates without filters through the local engine.
2. Open ElastiCache in Studio and look for events and maintenance for a cache cluster.
3. Observe that Studio has no screen for this task.

## Expected

- Events and update actions show the returned source, target and status for clusters and replication groups.
- Inspect events and maintenance on clusters and groups with DescribeEvents, DescribeServiceUpdates and DescribeUpdateActions. BatchApplyUpdateAction and BatchStopUpdateAction accepted with per-target outcomes, no completion established. Include maintenance, upgrade scheduling, snapshot schedules, SNS notification and log delivery settings on clusters here.
- Verify supported actions against fresh local reads. Show refusals and unavailable operations distinctly. Confirm destructive actions against the named local target.

## Out of scope

Other ElastiCache workflows, changes to other services, real AWS requests and data-plane verification.
