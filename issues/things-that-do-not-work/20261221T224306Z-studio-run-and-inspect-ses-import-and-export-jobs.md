Issue-Id: 821
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.jobs|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Run and inspect SES import and export jobs

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up K of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Run imports and exports (GetImportJob, GetExportJob, CancelExportJob, §3e). Exports depend on VDM.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Both returned 200. An absent source bucket produced FailureInfo and a cancelled export read CANCELLED (rd:22–23 and v2o:43,47–48).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call ListImportJobs and ListExportJobs directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Create, list and inspect both job types. Surface source failures and the VDM prerequisite. Show cancellation on the selected export after readback.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
