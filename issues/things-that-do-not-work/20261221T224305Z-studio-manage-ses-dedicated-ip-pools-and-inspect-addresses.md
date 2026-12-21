Issue-Id: 819
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.ip-pools|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES dedicated IP pools and inspect addresses

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up I of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Manage dedicated IP pools and inspect IPs (GetDedicatedIpPool, PutDedicatedIpPoolScalingAttributes, DeleteDedicatedIpPool, GetDedicatedIps, §3e). Individual IP changes only saw absent IPs.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Both returned 200. Pool scaling read back and absent address operations returned 404 (rd:18,13 and v2p:8,11,15–17).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call ListDedicatedIpPools and GetDedicatedIps directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Create, inspect, change scaling and delete pools. Show assigned addresses or the actual empty list. Offer address changes only where supported.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
