Issue-Id: 814
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.configuration-sets|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES configuration sets and event destinations

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up D of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Configure sending and event destinations through both configuration set groups, DescribeConfigurationSet, GetConfigurationSet, GetConfigurationSetEventDestinations, destination CRUD, UpdateConfigurationSet* and PutConfigurationSet* options. v2 PutConfigurationSetTrackingOptions is a 501 action.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). The v2 set appeared in the v1 list. Reading destinations returned 200 before set deletion and 404 afterwards (v1c:7 and v2c:41,53–54).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call sesv2 CreateConfigurationSet with ConfigurationSetName cs-ident and ses ListConfigurationSets directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Both versions expose the same sets. Destination and option changes match direct readback. Show unsupported tracking updates distinctly.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
