Issue-Id: 770
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area-lists|inert-pagination
Issue-Check-Ids:
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Hide a list's pagination in the AWS area when the list has no other page

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A list of the AWS area shows its pagination control also when there is nothing to page: on an empty list and on a list whose single page is whole, the control shows page 1 with both arrows unavailable. The critique of issue 76 found it on the Kinesis streams list (P3) and it was left there, because every list of the area shows its pagination the same way (`sqs/pages/queue-list-page.tsx`, `s3/pages/bucket-list-page.tsx`, the DynamoDB and Lambda lists), and one list that hides it would differ from the others. The change belongs to the area's lists together.

## Evidence
- `.pm/issue-76/review-final.md` (the critique of issue 76, round 1, on `feat/76` at 53ef8231), P3: "S1 [studio/src/providers/aws/area/services/kinesis/pages/streams-page.tsx:146] The empty list and the complete single-page list show inert pagination controls."
- `studio/src/providers/aws/area/services/kinesis/pages/streams-page.tsx`: the table's `pagination` is always a `Pagination`, whatever `pagesCount` and `openEnd` are; so in the other services' list pages named above.
- Captures of the round: `emuforge-76/output/captures/final-*/` (the worktree's ignored output).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator.
2. Open `/aws/kinesis/streams` (or the list of SQS queues or S3 buckets).
3. The empty list shows a pagination control with page 1 and two unavailable arrows.

## Expected
- A list of the area whose first page is settled and has no further page shows no pagination control.
- Wherever a previous or next page exists, the control is shown and works as today.
- Every list of the area behaves the same.

## Out of scope
A list's page size, its reads and its tokens. The shared frame for list pages, which has its own issue (476) and may be where this is done.
