Issue-Id: 857
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cloudfront.realtime-logs|screens
Issue-Check-Ids:
Issue-Commit: 4837f128c6da2ee3c439a29e1357cbb4b15640d4

# Configure CloudFront realtime logs and inspect associated distributions

> Identified against commit `4837f128c6da2ee3c439a29e1357cbb4b15640d4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio lacks the CloudFront workflow to configure CloudFront realtime logs and inspect associated distributions. Direct requests to the local aws-emulator expose this resource family.

## Evidence

Issue #125, aws-emulator 1.0.1358, `output/logs/cloudfront-entries/index.tsv` in the issue worktree. CreateRealtimeLogConfig returned 201 and ListDistributionsByRealtimeLogConfig returned 200.

## Steps to Reproduce

1. Start Studio with a fresh local emulator.
2. Open `/aws/cloudfront` and look for Realtime log configs.
3. Try to open its list and start creation from the service navigation.

## Expected

Lists and details match local reads. Supported creates, updates and deletions are visible on refresh.
Show the saved log fields and destinations and list distributions using the selected configuration.

## Out of scope

Other CloudFront resource families, data-plane behavior and changes to the emulator.
