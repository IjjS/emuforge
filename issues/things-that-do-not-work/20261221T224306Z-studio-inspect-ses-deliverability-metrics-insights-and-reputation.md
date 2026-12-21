Issue-Id: 822
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.insights|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Inspect SES deliverability metrics, insights and reputation

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up L of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Inspect VDM metrics, insights, recommendations and reputation where observable (BatchGetMetricData, GetMessageInsights, GetEmailAddressInsights, ListRecommendations, ListReputationEntities, GetReputationEntity, UpdateReputationEntity*, §§5–6). No fabricated entities or deliverability dashboard. Exclude the 501 dashboard, reports, statistics and campaigns.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Both returned 200. BatchGetMetricData returned empty timestamps and values with VDM enabled (rd:25–26 and v2o:50).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call ListRecommendations and ListReputationEntities directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Display actual metrics, recommendations, address and message insights, empty results and refusals. Reflect supported reputation edits on existing entities only.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
