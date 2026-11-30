Issue-Id: 736
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|logs.group-key-change|missing-form
Issue-Check-Ids:
Issue-Commit: 3d1cce429033b2dfe2a4926856a793183454ae2a

# Let a CloudWatch Logs group's KMS key be changed after its creation

> Identified against commit `3d1cce429033b2dfe2a4926856a793183454ae2a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 681 lets Create log group choose a KMS key and shows it on the group's page, but Studio has no way to change
or remove a group's key afterwards. The AWS CLI does it with `aws logs associate-kms-key` and
`aws logs disassociate-kms-key`.

## Evidence

aws-emulator 1.0.828 (release 2026.11.29, commit `8efedad2a5d297ab9194be45103e4c1215e520ce`), called directly with the AWS CLI on 2026-11-30 while planning issue 681:

- `AssociateKmsKey` with the ARN of an enabled key whose key policy lets the Logs service use it was accepted, and
  `DescribeLogGroups` then read that ARN as the group's `kmsKeyId`; with a key whose policy does not, it answered
  `AccessDeniedException`.
- `DisassociateKmsKey` was accepted and the group then read no `kmsKeyId`.
- On `main` at `3d1cce42`, `studio/src/providers/aws/area/services/logs/` holds no call of either operation.

## Steps to Reproduce

1. Start the emulator and Studio, create a log group from Studio.
2. Open the group's page.
3. Look for a way to set or remove its KMS key.

## Expected

- The group's page offers to change its KMS key: a choice of the emulator's enabled keys started on the group's
  own, and "No key" (`studio/references/create-forms.md`, C2a).
- Saving sends `AssociateKmsKey` or `DisassociateKmsKey`, and the emulator reports the group with the chosen key or
  none.
- A key the emulator refuses is shown with the emulator's code and message, and the group keeps its key.

## Out of scope

- Writing a key's policy for the Logs service.
