Issue-Id: 705
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|s3.object-forms|members-and-choices
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Offer storage class, encryption, tags and Object Lock on S3's upload and copy forms

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

S3's object forms take only a key, a content type and user metadata. Upload (`PutObject`, `CreateMultipartUpload`)
and copy (`CopyObject`) accept further members of an offered kind that change what the emulator records of the
object: its storage class, its server-side encryption and KMS key, its tags, its Object Lock mode, retention date and
legal hold, and its content headers. Issue 679 left them out of its S3 forms (its requirement, sections 4 S4 and 9)
to keep to the fields that name what the emulator holds. They follow the rule of `studio/references/create-forms.md`:
the storage class is chosen from the model's enumeration less the classes the emulator refuses; the key is chosen from
the emulator's enabled keys.

## Evidence

Probed on aws-emulator 1.0.757 (issue 679, `.pm/issue-679/probe/probe-3.log` §9, `probe-8.log` §1, `probe-10.log` §1;
the folder is not tracked, so the lines are restated): `PutObject` accepts `StorageClass` STANDARD, REDUCED_REDUNDANCY,
STANDARD_IA, ONEZONE_IA, INTELLIGENT_TIERING, GLACIER, DEEP_ARCHIVE, GLACIER_IR and refuses OUTPOSTS, SNOW,
EXPRESS_ONEZONE, FSX_OPENZFS, FSX_ONTAP; `aws:kms` with any enabled key is accepted, with a disabled key or one that
does not exist refused; `AES256`, `Tagging` accepted. `CopyObject` with `StorageClass` STANDARD_IA accepted and read.
On `main`: `studio/src/providers/aws/area/services/s3/pages/upload-page.tsx`,
`studio/src/providers/aws/area/services/s3/components/object-change-dialog.tsx` and `object-change-properties.tsx`
send none of these members.

## Steps to Reproduce

1. Open a bucket's upload page and an object's Copy and Edit properties dialogs in Studio.
2. Compare the fields with the input members of `PutObject`, `CreateMultipartUpload` and `CopyObject`.

## Expected

- The upload and copy forms offer storage class, encryption with a chosen key, tags and Object Lock where the bucket
  has it, each per `create-forms.md` (C1 to C5), with a parameter table made from calls to the emulator.
- What each choice sets is shown by the object page afterwards.

## Out of scope

- The bucket forms and the copy dialog's destination bucket (issue 679).
