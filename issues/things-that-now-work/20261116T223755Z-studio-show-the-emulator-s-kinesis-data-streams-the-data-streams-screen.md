Issue-Id: 76
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|kinesis|data-streams-list
Issue-Check-Ids: studio.kinesis-streams-made-outside-are-listed-and-read,studio.kinesis-create-stream,studio.kinesis-change-a-stream,studio.kinesis-delete-stream,studio.kinesis-read-and-put-records,studio.kinesis-request-list-streams,studio.kinesis-request-list-streams-next-page,studio.kinesis-request-read-stream,studio.kinesis-request-read-stream-on-demand,studio.kinesis-request-read-stream-not-held,studio.kinesis-request-read-stream-follows-a-create,studio.kinesis-request-list-shards,studio.kinesis-request-list-shards-next-page,studio.kinesis-request-list-stream-tags,studio.kinesis-request-create-stream-provisioned,studio.kinesis-request-create-stream-on-demand,studio.kinesis-request-create-stream-with-record-size-and-tags,studio.kinesis-request-create-stream-name-held,studio.kinesis-request-create-stream-over-the-shard-limit,studio.kinesis-request-delete-stream,studio.kinesis-request-delete-stream-with-consumers,studio.kinesis-request-increase-retention,studio.kinesis-request-decrease-retention,studio.kinesis-request-update-shard-count,studio.kinesis-request-update-stream-mode,studio.kinesis-request-add-stream-tags,studio.kinesis-request-remove-stream-tags,studio.kinesis-request-start-read-oldest,studio.kinesis-request-start-read-new-only,studio.kinesis-request-start-read-from-a-time,studio.kinesis-request-read-records-more,studio.kinesis-request-read-records-closed-shard,studio.kinesis-request-read-records-not-text,studio.kinesis-request-put-record,studio.kinesis-request-put-record-empty-data
Issue-Commit: fe28fb4faecc4a824bf214f5b547ac759ca7f7aa

# Show the emulator's Kinesis data streams: the Data streams screen

> Identified against commit `fe28fb4faecc4a824bf214f5b547ac759ca7f7aa`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

`/aws/kinesis` says "no screen yet". Amazon Kinesis is in Studio's list of services (`studio/src/providers/aws/services.ts`)
and the owner has captures of its console, so it gets its first screen: Data streams, the data streams the emulator holds,
whoever made them, with the list's own actions.

The screen is built to the AWS screen policy (`studio/AGENTS.md`) the way the S3 bucket list was (issue 56): a
`console` screen of the area with its entry in `screens.ts`, its reference spec under
`studio/references/console/kinesis/`, its calls through the engine, and the states the policy names.

Before anything is designed, the requirement finds out what the emulator answers for this service: which of the
list's operations it implements, which it answers 501 for, and whether it knows the service at all. If the
emulator does not know the service, this issue is closed out with that evidence and nothing is built.

Scope: the one list. What a row's name leads to and what each action does while its own screen or dialog does
not exist yet is for the requirement to say, as issue 56 settled it for S3.

Reference: the AWS console's "Data streams" screen, for structure and vocabulary: the owner's captures under
`docs/aws-console/kinesis/` in the main checkout (outside git; `04-data-streams.png` and its neighbours) and the AWS user
guide. Nothing of the captures is copied into the repository.

## Evidence

```
$ grep -n "'/kinesis'" studio/src/providers/aws/services.ts
```

lists the service, and `/aws/kinesis` renders the area's "no screen yet" page. `studio/references/console/kinesis/`
does not exist.

## Steps to Reproduce

1. Start EmuForge, create one of the service's data streams in the emulator with any tool, open `/aws/kinesis`.
2. The page says there is no screen yet; nothing the emulator holds is shown.

## Expected

- `/aws/kinesis` shows the emulator's data streams in a Cloudscape table that follows the console's list in structure and
  vocabulary, with only the parts the emulator has; each part left out is recorded in the screen's reference
  spec under `omitted` with its evidence.
- Resources made outside Studio appear; the list is read from the emulator through the engine each time it
  opens or is refreshed, never from a browser cache.
- Loading, empty, the emulator not reachable, and an operation the emulator answers 501 for each have their own
  state in EmuForge's own words, in Cloudscape's patterns for them.
- The local-emulator notice names this screen's resources and can be closed and brought back with its (i)
  control; the breadcrumbs read `EmuForge > AWS > Kinesis > Data streams`.
- The screen passes the structure score against its reference spec and the critique, seeded and empty.
- Integration checks run every state against a real emulator, and compare what the screen shows with what the
  emulator answers directly.
- Nothing is sent to real AWS; no key reaches the browser.

## Out of scope

- A resource's own page and the create, edit and delete flows: each is its own issue.
- Every other entry of the console's navigation for this service.
- Any other service.
