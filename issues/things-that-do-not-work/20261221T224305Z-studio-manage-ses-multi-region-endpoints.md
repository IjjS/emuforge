Issue-Id: 820
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.endpoints|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES multi-region endpoints

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up J of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Manage multi-region endpoints (GetMultiRegionEndpoint, DeleteMultiRegionEndpoint, v2o:1–9).

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). List returned 200. Creation reported CREATING, the read added the home region and deletion reported DELETING (rd:24 and v2o:1–9).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call ListMultiRegionEndpoints directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

List, create, inspect and delete endpoints. Show returned routes and in-progress states until the emulator reports the result.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
