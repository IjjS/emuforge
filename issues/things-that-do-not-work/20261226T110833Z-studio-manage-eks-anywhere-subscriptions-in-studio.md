Issue-Id: 875
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|eks.subscriptions|service-screens
Issue-Check-Ids:
Issue-Commit: 5e2df84149a3120738a52404dedd5ad75c8c8ba5

# Manage EKS Anywhere subscriptions in Studio

> Identified against commit `5e2df84149a3120738a52404dedd5ad75c8c8ba5`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

EKS follow-up 6 of 6 after #166. The initial cluster screens leave Anywhere subscriptions without dedicated screens. Developers need to inspect and manage these resources created by other tools.

## Evidence

On aws-emulator 1.0.1393, ListEksAnywhereSubscriptions returned 200 and listed the seeded resources. Issue 166 probe in emuforge-166/output/logs/eks-inventory/p4-access.log:98–110 and p6-gaps.log:17–19. Reproduce with the calls below.

## Steps to Reproduce

1. Start with a fresh local emulator. Through the local API call CreateEksAnywhereSubscription with a name, a 12 month term and one cluster license.
2. Check ListEksAnywhereSubscriptions directly. Open EKS in Studio and try to inspect and manage the returned resources.

## Expected

List externally created resources in their proper scope, open each detail, create and remove resources with confirmation for destructive actions, and manage tags where supported. Change renewal and request deletion with confirmation. Show the actual refusal for active subscriptions. Isolate fixtures that cannot be deleted.
Verify all supported actions against direct emulator reads. Follow the current Studio AWS area policy and probe each operation again before design.

## Out of scope

Other resource families and any connection to a real cluster or AWS.
