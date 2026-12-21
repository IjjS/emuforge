Issue-Id: 815
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.account|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES account sending and suppression

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up E of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Inspect and change account sending, quota, statistics, production access and suppression (GetAccount, PutAccount*, GetSendQuota, GetSendStatistics, Get/UpdateAccountSendingEnabled, Get/DeleteSuppressedDestination). Production access affected suppression writes.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Both returned 200. PutSuppressedDestination failed in the sandbox and succeeded after production access was granted (rd:12,27 and v2p:21,60).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call GetAccount and ListSuppressedDestinations directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Show each version’s quota and activity, account settings and access state. Reflect sending changes and suppression preferences. Show sandbox refusals and verify added and removed addresses.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
