Issue-Id: 735
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|dynamodb.indexes-and-table-settings|missing-form
Issue-Check-Ids:
Issue-Commit: 3d1cce429033b2dfe2a4926856a793183454ae2a

# Offer secondary indexes on DynamoDB Create table and add a table settings form

> Identified against commit `3d1cce429033b2dfe2a4926856a793183454ae2a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio's DynamoDB Create table form offers no secondary index, and no form changes a table after its creation. The
items screen already reads through an index of a table (`dynamodb/components/items-explorer.ts`), so a developer
must make the index with the AWS CLI to use it. Issue 681 added table class, deletion protection, encryption, stream
and tags to Create table and deferred the indexes by a provisional plan decision (`.pm/issue-681/decisions-needed.md`):
they are a new part of the form, a repeating structure of keys and projections, with no choice from what the
emulator holds. A table's class, deletion protection, stream, encryption and tags likewise cannot be changed from
Studio after the create (`UpdateTable`, `TagResource`, `UntagResource`).

## Evidence

aws-emulator 1.0.828 (release 2026.11.29, commit `8efedad2a5d297ab9194be45103e4c1215e520ce`), called directly with the AWS CLI on 2026-11-30 while planning issue 681:

- `CreateTable` with `LocalSecondaryIndexes` and with `GlobalSecondaryIndexes` was accepted, and `DescribeTable`
  read the indexes back.
- `CreateTable` with `TableClass`, `DeletionProtectionEnabled`, `SSESpecification`, `StreamSpecification` and `Tags`
  was accepted and each was read back (`DescribeTable`, `ListTagsOfResource`).
- On `main` at `3d1cce42`, `studio/src/providers/aws/area/services/dynamodb/pages/create-table-page.tsx` sends no
  index, and the service's folder holds no call of `UpdateTable`.

## Steps to Reproduce

1. Start the emulator and Studio, open DynamoDB, "Create table".
2. Look for a way to add a global secondary index.
3. Create the table, open its page and look for a way to turn deletion protection on.

## Expected

- Create table offers local and global secondary indexes (name, keys with their types, projection), and the
  emulator reports the table with them.
- A table settings form changes what `UpdateTable` and the tag operations accept and a read shows, by
  `studio/references/create-forms.md` (C2a), and the emulator reports the change.
- An operation the emulator answers 501 is shown as "Not implemented by the emulator" with its name.

## Out of scope

- The members issue 681 left out with a reason (`OnDemandThroughput`, `WarmThroughput`, `ResourcePolicy`, the global
  table members).
