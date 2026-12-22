Issue-Id: 768
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kinesis|shards-and-bulk-records
Issue-Check-Ids: studio.kinesis-split-and-merge-shards studio.kinesis-route-and-read-a-batch studio.kinesis-request-describe-limits studio.kinesis-request-split-shard studio.kinesis-request-split-closed-shard studio.kinesis-request-merge-shards studio.kinesis-request-merge-stale-shards studio.kinesis-request-list-merged-shards studio.kinesis-request-put-record-explicit studio.kinesis-request-put-record-explicit-empty studio.kinesis-request-put-records-default studio.kinesis-request-put-records-explicit studio.kinesis-request-put-records-mixed studio.kinesis-request-put-records-missing-stream studio.kinesis-request-start-read-at-sequence studio.kinesis-request-start-read-after-sequence studio.kinesis-request-start-read-wrong-shard
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Split and merge a Kinesis stream's shards, put several records, read from a sequence number, show the account's limits

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A stream's page (issue 76) changes a stream's shards only by its count, puts one record at a time, and starts a read at the oldest record, at now or at a time. It cannot split one shard or merge two, put several records in one call, choose the shard of a put (`ExplicitHashKey`), or start a read at or after a sequence number; and the account's limits (how many open shards of the 1000 are used, which the create form's refusal names) are shown nowhere.

Reference: the AWS console's Amazon Kinesis screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 76 are: screens of the AWS area in `services/kinesis/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 76 (logs under `.pm/issue-76/probe/` in the main checkout, outside git):

- `SplitShard` answers 200; the stream is `UPDATING`, then `ACTIVE`; the parent is closed and still read, and two children are listed. A closed shard and a hash key outside the shard are 400 `InvalidArgumentException`. `MergeShards` answers 200 for two adjacent open shards and 400 otherwise (`probe-3.log`, section 5).
- `PutRecords` answers 200 with `FailedRecordCount` and a row per record; 1 to 500 records (0 and 501 are 400) (`probe-3.log`, section 2).
- `GetShardIterator` answers for `AT_SEQUENCE_NUMBER` and `AFTER_SEQUENCE_NUMBER` with a sequence number of that shard, and 400 `InvalidArgumentException` for one of no record (`probe-3.log`, section 3).
- `ListShards` takes a `ShardFilter` (`AT_LATEST`, `AT_TRIM_HORIZON`, `FROM_TRIM_HORIZON`, `AFTER_SHARD_ID`, `AT_TIMESTAMP`) (`probe-3.log`, section 5).
- `DescribeLimits` answers `ShardLimit` 1000, `OpenShardCount`, `OnDemandStreamCount` and its limit, `ChannelCount` and its limit; `DescribeAccountSettings` and `UpdateAccountSettings` answer the billing commitment's status (`probe-2.log`, section 11).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a stream of two shards and put records into it.
2. Open the stream's page in Studio.
3. No action splits or merges a shard or puts several records; the Records part offers three starts and none by a sequence number; no screen shows the account's limits.

## Expected
- One shard can be split and two adjacent shards merged; a refusal is shown with its reason, and the page follows the stream's status by itself.
- Several records can be put at once, with the result of each; a put can name the shard's hash key.
- A read can start at or after a sequence number of the chosen shard.
- The account's limits are shown where a developer meets them.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Kinesis follow-ups of issue 76 hold.
