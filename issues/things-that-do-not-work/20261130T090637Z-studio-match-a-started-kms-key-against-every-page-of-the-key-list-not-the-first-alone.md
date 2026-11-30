Issue-Id: 739
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|area.started-choice|later-key-pages-not-matched
Issue-Check-Ids:
Issue-Commit: 1e2208abb51fb7e00c4657179e03e8c2ba96ec2e

# Match a started KMS key against every page of the key list, not the first alone

> Identified against commit `1e2208abb51fb7e00c4657179e03e8c2ba96ec2e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

A setting that starts on a resource's own KMS key (SNS topic settings' "Encryption key", issue 681; Secrets
Manager's lifecycle dialog on `main`) matches that key against the list the choice has read, and shows it as "Not
in the emulator's list" once the list has ended without it. The list is recorded only from the first page of the
key list: a later page arrives by another function and is never recorded. With more keys than one `ListKeys` page
holds, a key on a later page is not resolved to its listed option, and a key the emulator does not hold never gets
"Not in the emulator's list".

Found by the implementation review of issue 681 (round 2) by reading the code; it was not reproduced on an
emulator. It needs more keys than one `ListKeys` page (no `Limit` is sent).

## Evidence

At `1e2208ab` on `feat/681`:

- `studio/src/providers/aws/area/services/sns/components/started-choice.ts`, the `read` wrapper: it records a page
  only when it comes through the source's `read`, and sets `ended` from that page's `next`.
- `studio/src/providers/aws/area/components/kms-key-choices.ts`, `listKeys`: a page with a `NextMarker` carries
  `readNext`.
- `studio/src/providers/aws/area/components/use-paged-choices.ts`, the query function: a further page is read with
  `pageParam.readNext` when the page before carries one, in place of `read`.
- So after the first page of keys `listed.ended` stays false and later pages are never appended.
- `studio/src/providers/aws/area/services/secretsmanager/components/lifecycle/started-choice.ts` on `main` wraps
  `read` the same way.

## Steps to Reproduce

1. Start the emulator and create more KMS keys than one `ListKeys` answer holds.
2. Create an SNS topic whose `KmsMasterKeyId` is a key id the emulator does not hold, and one whose key is on a
   later page of the list.
3. Open each topic's Settings in Studio and look at "Encryption key".

## Expected

- A page read through `readNext` is recorded like one read through `read`: appended, and ending the list when it
  carries no further page.
- The topic whose key no listed key matches shows it as "Not in the emulator's list" once every page is read; the
  topic whose key is on a later page shows that key's option.
- The same for Secrets Manager's copy; one shared part for both if the area's rules allow it.

## Out of scope

- The queue and function sources, whose later pages come through `read`.
