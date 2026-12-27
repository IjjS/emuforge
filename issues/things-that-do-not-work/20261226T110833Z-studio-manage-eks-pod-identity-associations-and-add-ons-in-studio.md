Issue-Id: 872
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|eks.addons|service-screens
Issue-Check-Ids:
Issue-Commit: 67f5571786cfa2638d674188cedaf6b1db58280c

# Manage EKS pod identity associations and add-ons in Studio

> Identified against commit `67f5571786cfa2638d674188cedaf6b1db58280c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

EKS follow-up 3 of 6 after #166. The initial cluster screens leave pod identity associations and add-ons without dedicated screens. Developers need to inspect and manage these resources created by other tools.

## Evidence

On aws-emulator 1.0.1393, ListPodIdentityAssociations and ListAddons returned 200 and listed the seeded resources. Issue 166 probe in emuforge-166/output/logs/eks-inventory/p4-access.log:81–96 and p5-compute.log:55–84. Reproduce with the calls below.

## Steps to Reproduce

1. Start with an active local EKS cluster. Through the local API call CreatePodIdentityAssociation with a namespace, service account and role, then CreateAddon with an available add-on name.
2. Check ListPodIdentityAssociations and ListAddons directly. Open EKS in Studio and try to inspect and manage the returned resources.

## Expected

List externally created resources in their proper scope, open each detail, create and remove resources with confirmation for destructive actions, and manage tags where supported. Change pod roles and add-on versions and configuration. Read compatible versions and schemas, show related associations and inspect add-on updates.
Verify all supported actions against direct emulator reads. Follow the current Studio AWS area policy and probe each operation again before design.

## Out of scope

Other resource families and any connection to a real cluster or AWS.
