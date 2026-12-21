Issue-Id: 818
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.tenants|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES tenants and resource associations

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up H of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Manage tenant associations in both directions (GetTenant, ListResourceTenants, DeleteTenantResourceAssociation, DeleteTenant, §3e).

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). Creation returned an ID and ARN. Both association directions read back and a duplicate returned AlreadyExistsException (v2p:85,94,97–98).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call CreateTenant with TenantName ten1 and ListTenantResources for ten1 directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

Create, inspect and delete tenants. Attach and detach resources and verify membership from both directions without duplicating an association.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
