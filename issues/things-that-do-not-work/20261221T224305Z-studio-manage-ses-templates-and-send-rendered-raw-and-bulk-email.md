Issue-Id: 813
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.templates|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES templates and send rendered, raw and bulk email

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up C of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Compose reusable templates and render them (Get/Update/DeleteTemplate, TestRenderTemplate and v2 email equivalents), send template, bulk and raw mail (SendTemplatedEmail, SendBulkTemplatedEmail, SendRawEmail, SendEmail, SendBulkEmail). Manage custom verification templates and SendCustomVerificationEmail.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Both returned 200. TestRenderTemplate returned MIME text and rejected missing data with MissingRenderingAttribute (rd:10,21 and v1t:17–18).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call ListTemplates and ListEmailTemplates directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Shared templates appear across versions. Show rendered content, missing variables, message IDs and per-recipient failures as returned. Include custom verification template CRUD and sending.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
