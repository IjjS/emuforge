Issue-Id: 854
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cloudfront.origins|screens
Issue-Check-Ids:
Issue-Commit: 4837f128c6da2ee3c439a29e1357cbb4b15640d4

# Manage CloudFront origin access identities, controls and VPC origins

> Identified against commit `4837f128c6da2ee3c439a29e1357cbb4b15640d4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio lacks the CloudFront workflow to manage CloudFront origin access identities, controls and VPC origins. Direct requests to the local aws-emulator expose this resource family.

## Evidence

Issue #125, aws-emulator 1.0.1358, `output/logs/cloudfront-entries/index.tsv` in the issue worktree. CreateCloudFrontOriginAccessIdentity and CreateOriginAccessControl returned 201 and CreateVpcOrigin returned 202.

## Steps to Reproduce

1. Start Studio with a fresh local emulator.
2. Open `/aws/cloudfront` and look for Origin access controls.
3. Try to open its list and start creation from the service navigation.

## Expected

Lists and details match local reads. Supported creates, updates and deletions are visible on refresh.
Show the stored access settings and VPC origin status. Read, change and remove VPC origin resource policies where supported.

## Out of scope

Other CloudFront resource families, data-plane behavior and changes to the emulator.
