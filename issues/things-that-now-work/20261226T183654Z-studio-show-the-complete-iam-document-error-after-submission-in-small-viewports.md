Issue-Id: 885
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|iam.document-editor|obscured-validation
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/iam/components/document-editor.test.tsx studio-unit:src/providers/aws/area/services/iam/components/edit-policy-dialog.test.tsx studio-unit:src/providers/aws/area/services/iam/components/edit-trust-policy-dialog.test.tsx studio-unit:src/providers/aws/area/services/iam/components/inline-policy-dialog.test.tsx studio-unit:src/providers/aws/area/services/iam/pages/create-policy-page.test.tsx
Issue-Commit: c14d046f6240b7b677e8f844965d056d7b27121c

# Show the complete IAM document error after submission in small viewports

> Identified against commit `c14d046f6240b7b677e8f844965d056d7b27121c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

On small screens the IAM editor shows an invalid field after submission but the error can sit below the viewport or behind a dialog footer. Scrolling reveals it. Compare the complete message on the same Studio forms at desktop size.

## Evidence

Built Studio critique at c55332a0, `.pm/issue-852/review-final-r3.md:22`: Add inline at 320x700 hid the second line under the footer. Create policy at 640x400 left the error below the fold. The earlier Create observation measured the message at y=432–448 in a 400px viewport (`review-final-r2.md:23`).

## Steps to Reproduce

1. Open /aws/iam/policies/create in English against a fresh local emulator at 640x400. Enter a valid name and replace the document with `{"Statement": [],}`.
2. Choose Create policy and inspect the error before scrolling.
3. Create a role through Studio. At 320x700 open Add inline policy on its details page, enter a fresh name and the same malformed text, and submit. Inspect the error above the footer.

## Expected

After each invalid submission the complete message including the line and column is visible without manual scrolling. No part is covered by the dialog footer.

## Out of scope

Changing JSON acceptance, message wording or the requests sent to the emulator.
