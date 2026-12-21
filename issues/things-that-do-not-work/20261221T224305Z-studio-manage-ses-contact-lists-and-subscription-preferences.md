Issue-Id: 816
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.contacts|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES contact lists and subscription preferences

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up F of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Manage contact lists, topic preferences and contacts (Get/Update/DeleteContactList and Get/Update/DeleteContact, §3d).

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). ListContacts returned default preferences. Deleting the list left its contacts unreadable with 404 (v2t:65,75,77).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call CreateContactList with ContactListName cl1 and ListContacts for cl1 directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Create, inspect, edit and delete lists and their contacts. Distinguish defaults from explicit preferences and show unknown-topic refusals.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
