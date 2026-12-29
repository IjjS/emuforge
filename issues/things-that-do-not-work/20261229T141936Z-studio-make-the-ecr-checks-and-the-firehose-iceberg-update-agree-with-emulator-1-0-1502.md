Issue-Id: 909
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|ecr-firehose-checks|emulator-1.0.1502
Issue-Check-Ids: studio.ecr-delete-image, studio.ecr-delete-repository, studio.ecr-edit-and-preview-lifecycle-policy, studio.ecr-lifecycle-policy-made-outside-is-read-and-previewed, studio.ecr-repositories-made-outside-are-listed-and-read, studio.ecr-request-delete-image, studio.ecr-request-delete-image-not-held, studio.ecr-request-delete-repository, studio.ecr-request-list-images, studio.ecr-request-list-images-by-tag-status, studio.ecr-request-list-images-next-page, studio.ecr-request-read-preview-by-tag-status, studio.ecr-request-read-preview-expire, studio.ecr-request-read-preview-next-page, studio.ecr-request-read-preview-running, studio.ecr-request-read-preview-transition, studio.ecr-request-start-preview-of-stored-policy, studio.ecr-request-start-preview-of-text, studio.firehose-request-update-iceberg, studio.firehose-request-update-iceberg-common, studio.firehose-request-update-iceberg-logs, studio.firehose-request-update-iceberg-logs-disable
Issue-Commit: 006149cd9e47dbf75250710d4290d91851a5e867

# Make the ECR checks and the Firehose Iceberg update agree with emulator 1.0.1502

> Identified against commit `006149cd9e47dbf75250710d4290d91851a5e867`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The whole check of `main` on emulator 1.0.1502 (the machine's image moved from 1.0.1414 on 2026-12-29) fails 22
Studio checks that passed on 1.0.1414, in two groups.

- ECR, 18 checks (13 request, 5 browser): each ends before its own subject, when the check's set-up stores an
  image, with `InvalidParameterException: Invalid parameter at 'ImageManifest' failed to satisfy constraint: 'Image
  has to have at least 1 layer'`. The emulator now refuses the manifest the checks' support puts. Whether Studio's
  own ECR screens send or rely on such a manifest is not known.
- Firehose, 4 request checks (`studio.firehose-request-update-iceberg`, `-common`, `-logs`, `-logs-disable`): each
  ends after about 6 s with `RequestError: UpdateDestination failed: other.`. The other Firehose update checks
  passed. Whether the emulator now refuses what Studio sends for an Iceberg destination, or what the check sets
  up, is not known.

Every branch whose whole check takes these services fails on them until this is corrected.

## Evidence

- `pm-check .` on `main` at `0ddf81b7`, 2026-12-29, emulator 1.0.1502 (`29afc4321f9f1a6dbd5c889c9b7fd1e6c47f2b09`):
  `NOT PASSED`, step `integration`. The pm's copy of the step's log, not tracked:
  `.pm/run/evidence/main-1.0.1502-check-integration-20261229.log`.

```
studio: failed  studio.ecr-request-list-images (0.1s)  InvalidParameterException: Invalid parameter at 'ImageManifest' failed to satisfy constraint: 'Image has to have at least 1 layer'
studio: failed  studio.ecr-delete-repository (0.2s)  InvalidParameterException: Invalid parameter at 'ImageManifest' failed to satisfy constraint: 'Image has to have at least 1 layer'
studio: failed  studio.firehose-request-update-iceberg (6.3s)  RequestError: UpdateDestination failed: other.
studio: failed  studio.firehose-request-update-iceberg-logs-disable (6.4s)  RequestError: UpdateDestination failed: other.
```

- The same checks passed in the whole check of `main` on 1.0.1414 (2026-12-28) and in the whole check of
  `feat/105` at `ae955ff3` on 1.0.1414 (2026-12-29).
- The same run failed two engine checks (`engine.compose-databases-answer-on-described-host-ports`,
  `engine.compose-check-forms-omit-database-publications`) because Docker on the machine could not mount a folder
  under the checkout; that is the machine's, not this issue's.

## Steps to Reproduce

With the machine's emulator image at 1.0.1502, run the listed checks, for example
`.pm/bin/pm-check <worktree> --checks studio.ecr-request-list-images,studio.firehose-request-update-iceberg`.

## Expected

Each listed check passes on emulator 1.0.1502 and still shows what its confirmed scenario asks. Where Studio is
right against the emulator and only the check's set-up or expectation is stale, the check is corrected (a confirmed
check changes only on the pm's decision); where Studio sends what the emulator now refuses, Studio is corrected.

## Out of scope

Other services' checks. New ECR or Firehose screens. The two engine Compose checks of the same run.
