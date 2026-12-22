Issue-Id: 824
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kinesis|account-commitment
Issue-Check-Ids:
Issue-Commit: 68cd7c70edb9529cf6357af8c26784032a74686c

# Manage the Kinesis account’s minimum throughput billing commitment

> Identified against commit `68cd7c70edb9529cf6357af8c26784032a74686c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A fresh local Kinesis account has its minimum throughput billing commitment disabled. A developer cannot
enable it in Studio to try warm throughput on an on-demand stream. The reference is the same account
request sent directly to aws-emulator. Issue 767 covers the individual stream and 768 covers limits.

## Evidence
On aws-emulator 1.0.1352 the probe for 767 (emuforge-767/output/logs/767-settings-warm-throughput.log,
calls 3–6, 26–34 and 90–92) read DISABLED, saw UpdateStreamWarmThroughput refused, then enabled the
commitment with UpdateAccountSettings and read ENABLED with StartedAt and EarliestAllowedEndAt.
The stream update succeeded. A disable request returned ENABLED_UNTIL_EARLIEST_ALLOWED_END and an
update still succeeded. The Kinesis service folder at the identified commit has no UpdateAccountSettings.

## Steps to Reproduce
1. Start a fresh emulator and create an on-demand stream.
2. Request a warm throughput change directly on that stream and observe the commitment refusal.
3. Open Kinesis in Studio and look for a way to enable the account commitment.

## Expected
- The developer can inspect the account commitment, enable it and request its end through the engine.
- Studio shows the status and dates the emulator returns, including a pending end, and any refusal reason.
- Changes made outside Studio appear on a fresh read.

## Out of scope
Individual stream changes, other account limits, real AWS and engine changes.
