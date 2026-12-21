Issue-Id: 811
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.sender-settings|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES legacy verification and advanced sender settings

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up A of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Manage legacy identities and verified addresses, request verification (VerifyEmailIdentity, VerifyEmailAddress, VerifyDomainIdentity, VerifyDomainDkim), inspect GetIdentity*Attributes, DeleteIdentity and DeleteVerifiedEmailAddress. Include advanced sender settings across versions (SetIdentity* including SNS notifications, PutEmailIdentityMailFromAttributes, PutEmailIdentityDkimSigningAttributes, TagResource/UntagResource). These require separate topic, signing, tag and MAIL FROM forms.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Both returned 200 and the domain returned a verification token (iv1:6,11).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call VerifyEmailAddress for erin@v1.example and VerifyDomainIdentity for v1.example directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

The verified subset matches ListVerifiedEmailAddresses. Notification, signing, tag and MAIL FROM changes read back on the selected identity.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
