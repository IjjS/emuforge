Issue-Id: 758
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ecr|image-page
Issue-Check-Ids: studio.ecr-image-made-outside-is-read-from-its-row studio.ecr-remove-tags-from-an-image studio.ecr-request-read-image studio.ecr-request-read-image-not-held studio.ecr-request-read-image-repository-not-held studio.ecr-request-read-manifest studio.ecr-request-read-manifest-not-held studio.ecr-request-remove-tag studio.ecr-request-remove-last-tag studio.ecr-request-remove-tag-that-moved studio.ecr-request-archive-image studio.ecr-request-restore-image studio.ecr-request-read-scan-none studio.ecr-request-start-scan-and-read-complete studio.ecr-request-start-scan-and-read-failed studio.ecr-request-list-referrers studio.ecr-request-list-referrers-none studio.ecr-request-list-referrers-next-page studio.ecr-request-read-signing-status studio.ecr-request-read-replication-status
Issue-Commit: 76c0d6b1ac1d2c6fb755461d9564969f9899e9a0

# Add to the ECR screens: an image's own page, with its manifest, scan, storage class and tags

> Identified against commit `76c0d6b1ac1d2c6fb755461d9564969f9899e9a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The images' list of issue 74 shows one row for an image and deletes an image whole. Nothing shows an image's manifest, its scan and findings, its storage class, its signing and replication status or its referrers, and one tag cannot be removed from an image that keeps others. A developer checking what a build pushed has to leave Studio for the AWS CLI.

Reference: the AWS console's Amazon ECR screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 74 are: screens of the AWS area in `services/ecr/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1036 (release 2026.12.03) on a probe emulator of its own, signed with that emulator's files, while planning issue 74 (logs under `.pm/issue-74/probe/` in the main checkout, outside git):

- `BatchGetImage` answers 200 for a tag the repository holds, asked together with one it does not hold (`probe-2.short` 43, 44).
- `ListImageReferrers`, `DescribeImageReplicationStatus` and `DescribeImageSigningStatus` answer 200; `UpdateImageStorageClass` to `ARCHIVE` and back to `STANDARD` answers 200, and `DescribeImages` then gives the image as `ARCHIVED`, `ACTIVATING` and later `ACTIVE` (`probe-2.short` 47 to 52, `probe-5.log` 1).
- `StartImageScan` answers 200 with the status `PENDING` and `DescribeImageScanFindings` then 200 with `PENDING`; an image never scanned is 400 `ScanNotFoundException`, an image not held 400 `ImageNotFoundException`, an image whose manifest names no layers 400 `UnsupportedImageTypeException` (`probe-2.short` 75 to 80, `probe-3.short` 79 to 81). What a scan becomes after its first status was not observed.
- `BatchDeleteImage` by `imageTag` removes only that tag while another tag names the image (`probe-2.short` 84, `probe-4.log` 1).
- An image's tag is a text of any characters and its digest names it; issue 74 puts neither in an address.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a repository and push an image under two tags with any tool.
2. Open the repository's page in Studio and look at the image's row.
3. The row leads to no page of the image, and the only action removes the image with both tags.

## Expected
- An image has its own page, reached from its row: its digest, tags, push time, size, media types, status and manifest as the emulator holds them.
- A scan can be started and its status and findings read; the storage class can be changed and the status the emulator then gives is shown; signing status, replication status and referrers are shown.
- One tag can be removed from an image that keeps others, and the image stays.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other ECR follow-ups of issue 74 hold.
