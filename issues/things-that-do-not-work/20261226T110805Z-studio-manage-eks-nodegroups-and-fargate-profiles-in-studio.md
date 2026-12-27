Issue-Id: 870
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|eks.compute|service-screens
Issue-Check-Ids:
Issue-Commit: 078004634f528a473e9a02da3d19ac6c3ddaed73

# Manage EKS nodegroups and Fargate profiles in Studio

> Identified against commit `078004634f528a473e9a02da3d19ac6c3ddaed73`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

EKS follow-up 1 of 6 after #166. The initial cluster screens leave nodegroups and Fargate profiles without dedicated screens. Developers need to inspect and manage these resources created by other tools.

## Evidence

On aws-emulator 1.0.1393, ListNodegroups and ListFargateProfiles returned 200 and listed the seeded resources. Issue 166 probe in emuforge-166/output/logs/eks-inventory/p5-compute.log:12–29,46–53,138–153. Reproduce with the calls below.

## Steps to Reproduce

1. Start with an active local EKS cluster. Through the local API call CreateNodegroup with a node role and subnets, and CreateFargateProfile with a pod execution role and namespace selector.
2. Check ListNodegroups and ListFargateProfiles directly. Open EKS in Studio and try to inspect and manage the returned resources.

## Expected

List externally created resources in their proper scope, open each detail, create and remove resources with confirmation for destructive actions, and manage tags where supported. Change nodegroup scaling, labels, taints, repair settings and versions where supported. Inspect nodegroup updates. Both kinds can block cluster deletion.
Verify all supported actions against direct emulator reads. Follow the current Studio AWS area policy and probe each operation again before design.

## Out of scope

Other resource families and any connection to a real cluster or AWS.
