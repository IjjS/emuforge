Issue-Id: 871
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|eks.access|service-screens
Issue-Check-Ids:
Issue-Commit: 5d0bf21b0681c55df0e0384dd7abe14086615808

# Manage EKS access entries and identity providers in Studio

> Identified against commit `5d0bf21b0681c55df0e0384dd7abe14086615808`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

EKS follow-up 2 of 6 after #166. The initial cluster screens leave access entries and identity providers without dedicated screens. Developers need to inspect and manage these resources created by other tools.

## Evidence

On aws-emulator 1.0.1393, ListAccessEntries and ListIdentityProviderConfigs returned 200 and listed the seeded resources. Issue 166 probe in emuforge-166/output/logs/eks-inventory/p4-access.log:4–79. Reproduce with the calls below.

## Steps to Reproduce

1. Start with an active local EKS cluster. Through the local API call CreateAccessEntry with an IAM principal on an API mode cluster, then AssociateIdentityProviderConfig with an OIDC name, client ID and issuer.
2. Check ListAccessEntries and ListIdentityProviderConfigs directly. Open EKS in Studio and try to inspect and manage the returned resources.

## Expected

List externally created resources in their proper scope, open each detail, create and remove resources with confirmation for destructive actions, and manage tags where supported. Manage usernames and groups, associate, rescope and remove access policies, and associate and disassociate OIDC providers. Show mode restrictions and resulting updates.
Verify all supported actions against direct emulator reads. Follow the current Studio AWS area policy and probe each operation again before design.

## Out of scope

Other resource families and any connection to a real cluster or AWS.
