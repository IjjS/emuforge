Issue-Id: 832
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|elasticache.cache-parameter-groups|screens
Issue-Check-Ids:
Issue-Commit: ef1323060fec4967808752d13ffb16e5313915f6

# Inspect and tune ElastiCache parameter groups

> Identified against commit `ef1323060fec4967808752d13ffb16e5313915f6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

ElastiCache follow-up 6 of 10 from #167. Studio lacks a workflow for Cache parameter groups. The reference is the local emulator's ElastiCache Query API.

## Evidence

In #167 probes against aws-emulator 1.0.1352, DescribeCacheParameters returned 200 with 64 parameters for redis7. Studio's ElastiCache screens in `studio/src/providers/aws/area/services/elasticache/screens.ts` cover cache clusters only.

## Steps to Reproduce

1. Start a fresh local emulator and call DescribeCacheParameterGroups without filters through the local engine.
2. Open ElastiCache in Studio and look for Cache parameter groups.
3. Observe that Studio has no screen for this task.

## Expected

- Lists and detail pages reflect DescribeCacheParameterGroups, including resources made outside Studio. Users can create resources through CreateCacheParameterGroup and manage tags where supported.
- Inspect and tune cache parameter groups with DescribeCacheParameters, DescribeEngineDefaultParameters, ModifyCacheParameterGroup, ResetCacheParameterGroup and DeleteCacheParameterGroup.
- Verify supported actions against fresh local reads. Show refusals and unavailable operations distinctly. Confirm destructive actions against the named local target.

## Out of scope

Other ElastiCache workflows, changes to other services, real AWS requests and data-plane verification.
