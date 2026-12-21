Issue-Id: 812
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.policies|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES identity authorization policies

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up B of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Manage sending authorization policies on an identity with v1 List/Get/Put/DeleteIdentityPolicy or Policies and v2 GetEmailIdentityPolicies, Create/Update/DeleteEmailIdentityPolicy.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Creating p1 returned 200, a duplicate returned 400 and the updated action read back (iv2:111–114).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call CreateEmailIdentity for alice@mail.example and GetEmailIdentityPolicies for that identity directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

List, create, inspect, change and remove named policies on one identity. A duplicate refusal preserves the original policy.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
