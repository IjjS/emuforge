Issue-Id: 873
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|eks.capabilities|service-screens
Issue-Check-Ids:
Issue-Commit: 433b48a04cbb1a7383a503a6a4f43a2047277849

# Manage EKS capabilities in Studio

> Identified against commit `433b48a04cbb1a7383a503a6a4f43a2047277849`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

EKS follow-up 4 of 6 after #166. The initial cluster screens leave capabilities without dedicated screens. Developers need to inspect and manage these resources created by other tools.

## Evidence

On aws-emulator 1.0.1393, ListCapabilities returned 200 and listed the seeded resources. Issue 166 probe in emuforge-166/output/logs/eks-inventory/p5-compute.log:87–104,125–129. Reproduce with the calls below.

## Steps to Reproduce

1. Start with an active local EKS cluster. Through the local API call CreateCapability with KRO, a local capability role and RETAIN.
2. Check ListCapabilities directly. Open EKS in Studio and try to inspect and manage the returned resources.

## Expected

List externally created resources in their proper scope, open each detail, create and remove resources with confirmation for destructive actions, and manage tags where supported. Offer the supported capability types and changes, including role changes when a direct read confirms them. Inspect capability updates.
Verify all supported actions against direct emulator reads. Follow the current Studio AWS area policy and probe each operation again before design.

## Out of scope

Other resource families and any connection to a real cluster or AWS.
