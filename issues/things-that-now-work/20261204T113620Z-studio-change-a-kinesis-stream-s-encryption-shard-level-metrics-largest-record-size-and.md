Issue-Id: 767
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kinesis|stream-settings
Issue-Check-Ids: studio.kinesis-change-stream-encryption studio.kinesis-request-encryption-choices studio.kinesis-request-read-stream-settings studio.kinesis-request-start-encryption studio.kinesis-request-replace-encryption-key studio.kinesis-request-stop-encryption studio.kinesis-request-update-record-size studio.kinesis-request-enable-shard-metrics studio.kinesis-request-disable-shard-metrics studio.kinesis-request-read-cleared-metrics studio.kinesis-request-read-resource-policy studio.kinesis-request-put-resource-policy studio.kinesis-request-delete-resource-policy studio.kinesis-request-policy-already-removed studio.kinesis-request-setting-stream-gone studio.kinesis-request-policy-refused studio.kinesis-request-account-commitment studio.kinesis-request-warm-throughput studio.kinesis-request-read-warm-throughput
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Change a Kinesis stream's encryption, shard-level metrics, largest record size and resource policy

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A stream's page (issue 76) shows the stream's encryption, shard-level metrics and largest record size as read and changes none of them, and does not show the stream's resource policy at all. A developer who wants to try a stream encrypted with a local KMS key, or with a larger record size, has to use another tool.

Reference: the AWS console's Amazon Kinesis screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 76 are: screens of the AWS area in `services/kinesis/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 76 (logs under `.pm/issue-76/probe/` in the main checkout, outside git):

- `StartStreamEncryption` (`EncryptionType` `KMS` only, with `KeyId`) answers 200; the stream is `UPDATING`, then `ACTIVE`, and reads `EncryptionType` `KMS` with the key. A key the emulator's KMS does not hold is 400 `KMSNotFoundException`. `StopStreamEncryption` answers 200, and 400 `InvalidArgumentException` on a stream not encrypted (`probe-2.log`, section 7).
- `EnableEnhancedMonitoring` and `DisableEnhancedMonitoring` answer 200 with the metrics before and after, for named metrics and for `ALL`; the stream's read shows them at once; a name outside the enumeration and an empty list are 400 (`probe-2.log`, section 8).
- `UpdateMaxRecordSize` answers 200 by `StreamARN`, 1024 to 10240 KiB, read back at once; `PutRecord` enforces it (`probe-2.log`, section 6; `probe-4.log`).
- `GetResourcePolicy` answers `{}` as the policy of a stream with none; `PutResourcePolicy` stores a policy and refuses text that is not JSON and `{}` (400 `InvalidArgumentException`); `DeleteResourcePolicy` answers 200, and 400 `ResourceNotFoundException` a second time (`probe-2.log`, section 10).
- `UpdateStreamWarmThroughput` is 400 on every stream until the account's billing commitment is enabled (`probe-2.log`, section 6).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a stream.
2. Open the stream's page in Studio.
3. Encryption, shard-level metrics and the largest record size are shown and have no action; no policy is shown.

## Expected
- A stream's encryption can be started with a key the emulator's KMS holds and stopped; its shard-level metrics, its largest record size and its resource policy can be read and changed; a refusal is shown with its reason.
- The page shows what the read after a change gives.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. A link into the KMS screens. The warm throughput, unless the requirement's probe finds it changeable. What the other Kinesis follow-ups of issue 76 hold.
