Issue-Id: 859
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cloudfront.tenants|screens
Issue-Check-Ids:
Issue-Commit: 4837f128c6da2ee3c439a29e1357cbb4b15640d4

# Manage CloudFront tenant-only distributions, connection groups and tenants

> Identified against commit `4837f128c6da2ee3c439a29e1357cbb4b15640d4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio lacks the CloudFront workflow to manage CloudFront tenant-only distributions, connection groups and tenants. Direct requests to the local aws-emulator expose this resource family.

## Evidence

Issue #125, aws-emulator 1.0.1358, `output/logs/cloudfront-entries/index.tsv` in the issue worktree. ListConnectionGroups returned 200 and CreateDistributionTenant and CreateInvalidationForDistributionTenant returned 201.

## Steps to Reproduce

1. Start Studio with a fresh local emulator.
2. Open `/aws/cloudfront` and look for Distribution tenants.
3. Try to open its list and start creation from the service navigation.

## Expected

Lists and details match local reads. Supported creates, updates and deletions are visible on refresh.
Show tenant and connection group relationships, domain verification results and invalidations scoped to the selected tenant.

## Out of scope

Other CloudFront resource families, data-plane behavior and changes to the emulator.
