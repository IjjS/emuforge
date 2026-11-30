Issue-Id: 734
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|sqs.queue-settings|missing-form
Issue-Check-Ids:
Issue-Commit: 3d1cce429033b2dfe2a4926856a793183454ae2a

# Add a queue settings form to SQS that changes a queue's attributes and tags

> Identified against commit `3d1cce429033b2dfe2a4926856a793183454ae2a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio's SQS screens have no form that changes a queue after its creation, and Create queue offers only part of
what `CreateQueue` takes. A queue's delay, message retention period, receive wait time, visibility timeout, KMS data
key reuse period, deduplication scope, FIFO throughput limit, redrive allow policy, access policy and encryption can
be set with the AWS CLI (`aws sqs set-queue-attributes`, `aws sqs tag-queue`) and not from Studio, and the queue's
page shows none of them and no tags. Issue 681 left them out of Create queue because they are of no offered kind of
`studio/references/create-forms.md` (C5) and no screen reads them; they are the matter of a settings form.

## Evidence

aws-emulator 1.0.828 (release 2026.11.29, commit `8efedad2a5d297ab9194be45103e4c1215e520ce`), called directly with the AWS CLI on 2026-11-30 while planning issue 681:

- `CreateQueue` accepted and `GetQueueAttributes` read back `DelaySeconds` 0 to 900, `MessageRetentionPeriod` 60 to
  1209600, `ReceiveMessageWaitTimeSeconds` 0 to 20, `VisibilityTimeout` 0 to 43200, `KmsDataKeyReusePeriodSeconds`
  60 to 86400, and refused values outside those ranges.
- `RedriveAllowPolicy` `allowAll`, `denyAll` and `byQueue` with `sourceQueueArns` were accepted and read back; a
  queue whose policy is `denyAll` was then refused as another queue's dead-letter queue.
- `DeduplicationScope` and `FifoThroughputLimit` were accepted on a FIFO queue and refused on a standard one.
- Tags given on `CreateQueue` were read by `ListQueueTags`.
- On `main` at `3d1cce42`, `studio/src/providers/aws/area/services/sqs/` holds no call of `SetQueueAttributes`,
  `TagQueue`, `UntagQueue` or `ListQueueTags`.

## Steps to Reproduce

1. Start the emulator and Studio, create a queue `orders` from Studio.
2. Open the queue's page.
3. Look for a way to change its visibility timeout or its tags.

## Expected

- The queue's page shows the queue's attributes that `GetQueueAttributes` reads and its tags.
- A settings form changes them through `SetQueueAttributes`, `TagQueue` and `UntagQueue`, by the rules of
  `studio/references/create-forms.md` (C2a: each field starts from the queue; only what differs is sent), and the
  emulator reports the change.
- A value the emulator refuses is shown with the emulator's code and message, and nothing is changed.

## Out of scope

- Create queue's fields, which are issue 681's.
