Issue-Id: 769
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kinesis|channels
Issue-Check-Ids:
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Show the emulator's Kinesis channels, which the entries rule's model does not hold

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The emulator answers the six channel operations of Kinesis (`ListChannels`, `CreateChannel`, `DescribeChannel`, `UpdateChannel`, `DeleteChannel`, `UpdateStreamRecordDistributionStrategy`), which the SDK client Studio has installed (`@aws-sdk/client-kinesis` 3.1161.0) holds and the AWS CLI's model does not. Studio has no screen and no entry for them: the entries rule (`studio/references/aws-area.md`, "A service's entries") reads the model of `.pm/bin/probe-services.json` (the AWS CLI's, 39 operations), so issue 76 gave channels no entry.

This issue decides first where the entry comes from (the model the rule reads gaining the operations, or the rule saying what holds for a kind only the SDK client has), then builds the screens. A channel needs an IAM role and an S3 destination.

Reference: the AWS console's Amazon Kinesis screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 76 are: screens of the AWS area in `services/kinesis/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 76 (logs under `.pm/issue-76/probe/` in the main checkout, outside git):

- Each with an empty body: `ListChannels` 200 with `ChannelSummaries` empty; the other five 400 `ValidationException` for a missing member; none 501 (`probe-7.log`, section 1).
- `ListChannels` by `StreamARN` and by `StreamName` answers 200; `UpdateStreamRecordDistributionStrategy` on a provisioned stream is 400 `ValidationException` "... is in Provisioned mode." (`probe-7.log`, section 2).
- `DescribeLimits` answers `ChannelCount` 0 and `ChannelCountLimit` 50 (`probe-2.log`, section 11).
- No channel was created: its arguments were not probed.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator.
2. Open Kinesis in Studio.
3. The side navigation holds "Streams" and "Stream consumers" and no entry for channels.

## Expected
- The channels the emulator holds have an entry and are listed; one can be read, made, changed and deleted, as far as the emulator answers each operation with real arguments.
- A stream's record distribution strategy is shown and changed where the emulator takes it.
- An operation the emulator answers 501 for is said so on its screen, with the operation's name.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Kinesis follow-ups of issue 76 hold.
