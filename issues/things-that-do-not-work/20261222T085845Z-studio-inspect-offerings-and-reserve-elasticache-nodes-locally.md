Issue-Id: 836
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|elasticache.reserved-cache-nodes|screens
Issue-Check-Ids:
Issue-Commit: ef1323060fec4967808752d13ffb16e5313915f6

# Inspect offerings and reserve ElastiCache nodes locally

> Identified against commit `ef1323060fec4967808752d13ffb16e5313915f6`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

ElastiCache follow-up 10 of 10 from #167. Studio lacks a workflow for Reserved cache nodes. The reference is the local emulator's ElastiCache Query API.

## Evidence

In #167 probes against aws-emulator 1.0.1352, DescribeReservedCacheNodesOfferings returned 100 offerings and a Marker. PurchaseReservedCacheNodesOffering returned payment-pending. Studio's ElastiCache screens in `studio/src/providers/aws/area/services/elasticache/screens.ts` cover cache clusters only.

## Steps to Reproduce

1. Start a fresh local emulator and call DescribeReservedCacheNodes without filters through the local engine.
2. Open ElastiCache in Studio and look for Reserved cache nodes.
3. Observe that Studio has no screen for this task.

## Expected

- Lists and detail pages reflect DescribeReservedCacheNodes, including resources made outside Studio. Users can create resources through PurchaseReservedCacheNodesOffering and manage tags where supported.
- Inspect offerings and purchase reserved cache nodes locally via DescribeReservedCacheNodesOfferings and PurchaseReservedCacheNodesOffering. No deletion operation.
- Verify supported actions against fresh local reads. Show refusals and unavailable operations distinctly. Confirm destructive actions against the named local target.

## Out of scope

Other ElastiCache workflows, changes to other services, real AWS requests and data-plane verification.
