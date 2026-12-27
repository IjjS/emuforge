Issue-Id: 874
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|eks.authorities|service-screens
Issue-Check-Ids:
Issue-Commit: 5d38260767717653c90214fc664d3b8fbb764eea

# Manage EKS cluster certificate authorities in Studio

> Identified against commit `5d38260767717653c90214fc664d3b8fbb764eea`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

EKS follow-up 5 of 6 after #166. The initial cluster screens leave cluster certificate authorities without dedicated screens. Developers need to inspect and manage these resources created by other tools.

## Evidence

On aws-emulator 1.0.1393, ListCertificateAuthorities returned 200 and listed the seeded resources. Issue 166 probe in emuforge-166/output/logs/eks-cluster-forms/v1-actions.log:24–62. Reproduce with the calls below.

## Steps to Reproduce

1. Start with an active local EKS cluster. Through the local API call CreateCertificateAuthority and wait for its update to settle.
2. Check ListCertificateAuthorities directly. Open EKS in Studio and try to inspect and manage the returned resources.

## Expected

List externally created resources in their proper scope, open each detail, create and remove resources with confirmation for destructive actions, and manage tags where supported. Inspect signer and distribution status and validity, activate a replacement, switch back and delete an unused authority. Show refusals on the active signer. Keep certificate data out of logs and captures.
Verify all supported actions against direct emulator reads. Follow the current Studio AWS area policy and probe each operation again before design.

## Out of scope

Other resource families and any connection to a real cluster or AWS.
