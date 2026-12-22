Issue-Id: 828
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|elasticache.serverless-caches|screens
Issue-Check-Ids:
Issue-Commit: ef1323060fec4967808752d13ffb16e5313915f6

# Manage ElastiCache serverless caches

> Identified against commit `ef1323060fec4967808752d13ffb16e5313915f6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

ElastiCache follow-up 2 of 10 from #167. Studio lacks a workflow for Serverless caches. The reference is the local emulator's ElastiCache Query API.

## Evidence

In #167 probes against aws-emulator 1.0.1352, CreateServerlessCache returned 200 and the cache changed from creating to available. Studio's ElastiCache screens in `studio/src/providers/aws/area/services/elasticache/screens.ts` cover cache clusters only.

## Steps to Reproduce

1. Start a fresh local emulator and call DescribeServerlessCaches without filters through the local engine.
2. Open ElastiCache in Studio and look for Serverless caches.
3. Observe that Studio has no screen for this task.

## Expected

- Lists and detail pages reflect DescribeServerlessCaches, including resources made outside Studio. Users can create resources through CreateServerlessCache and manage tags where supported.
- Manage serverless caches with ModifyServerlessCache (one change at a time) and DeleteServerlessCache including final snapshot.
- Verify supported actions against fresh local reads. Show refusals and unavailable operations distinctly. Confirm destructive actions against the named local target.

## Out of scope

Other ElastiCache workflows, changes to other services, real AWS requests and data-plane verification.
