Issue-Id: 766
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|kinesis|stream-consumers
Issue-Check-Ids: studio.kinesis-consumers-made-outside-are-listed-and-read studio.kinesis-register-consumer studio.kinesis-deregister-consumer studio.kinesis-change-consumer-tags studio.kinesis-request-list-consumers studio.kinesis-request-list-consumers-next-page studio.kinesis-request-read-consumer studio.kinesis-request-read-consumer-not-held studio.kinesis-request-register-consumer studio.kinesis-request-register-consumer-without-tags studio.kinesis-request-register-consumer-name-held studio.kinesis-request-deregister-consumer studio.kinesis-request-deregister-consumer-registered-again studio.kinesis-request-list-consumer-tags studio.kinesis-request-tag-consumer studio.kinesis-request-untag-consumer
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Show a Kinesis stream's consumers: list, register, read, deregister

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A Kinesis stream's consumers are held by the emulator, and Studio shows only their number on the stream's page (issue 76): a consumer an application registered cannot be seen, and none can be registered or deregistered from Studio. The entry "Stream consumers" (`/aws/kinesis/stream-consumers`) exists since issue 76 and has no screen; its list is read inside a stream (`ListStreamConsumers` requires `StreamARN`).

Reference: the AWS console's Amazon Kinesis screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 76 are: screens of the AWS area in `services/kinesis/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 76 (logs under `.pm/issue-76/probe/` in the main checkout, outside git):

- `ListStreamConsumers` by `StreamARN` answers 200 with `Consumers` (`ConsumerName`, `ConsumerARN`, `ConsumerStatus`, `ConsumerCreationTimestamp`); `MaxResults` 1 to 10000, the next page by `NextToken` alone; a stream not held is 400 `ResourceNotFoundException`.
- `RegisterStreamConsumer` answers 200 with the consumer `CREATING`, then `ACTIVE`; a name the stream holds is 400 `ResourceInUseException`; the name is of `[a-zA-Z0-9_.-]`, 1 to 128 characters; `Tags` are kept; more than 5 consumers `CREATING` at once is 400 `LimitExceededException`.
- `DescribeStreamConsumer` answers by `ConsumerARN` or by `StreamARN` and `ConsumerName`; one not held is 400 `ResourceNotFoundException`. `DeregisterStreamConsumer` answers 200, and 400 a second time.
- A consumer's tags are read and set by its ARN (`ListTagsForResource`, `TagResource`).
- All in `probe-3.log`, section 6. `SubscribeToShard` answered an event stream and is not a screen's read.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a stream and register a consumer on it with any tool.
2. Open the stream's page in Studio.
3. The page shows "1" for the consumers and nothing of the consumer itself; the entry "Stream consumers" opens the area's entry page.

## Expected
- A stream's consumers are listed with name, status and when registered, and one can be read (its ARN, its tags).
- A consumer can be registered and deregistered; a refusal is shown with its reason.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. Reading records through a consumer (`SubscribeToShard`). What the other Kinesis follow-ups of issue 76 hold.
