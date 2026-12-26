Issue-Id: 852
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|iam.document-editor|fixed-width-editing
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/iam/components/document-editor.test.tsx studio-unit:src/providers/aws/area/services/iam/components/edit-policy-dialog.test.tsx studio-unit:src/providers/aws/area/services/iam/components/edit-trust-policy-dialog.test.tsx studio-unit:src/providers/aws/area/services/iam/components/inline-policy-dialog.test.tsx studio-unit:src/providers/aws/area/services/iam/pages/create-policy-page.test.tsx studio.iam-role-permission-changes-reach-the-emulator studio.iam-request-update-a-trust-policy studio.iam-request-policy-versions studio.iam-request-create-a-policy-with-path-and-tags
Issue-Commit: b8011de5b6a817ebcc630a0c6b8b8d1f4e84b376

# Use a fixed-width font for IAM JSON editing through a published Cloudscape API

> Identified against commit `b8011de5b6a817ebcc630a0c6b8b8d1f4e84b376`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
IAM users need aligned columns when editing indented JSON. The published Cloudscape Textarea uses a proportional font. The temporary fixed-width styling on the identified branch relies on an unpublished token format and is being removed in #537. This request covers editing. Issue #475 covers preformatted policy text across the AWS area.

## Evidence
Issue 537 implementation review r1 lines 8–20 identifies the dependency in IAM components/document-editor.tsx:12,65–78. In emuforge-537-s7/output/logs/s7-p1-font-probe.log the unthemed input used Open Sans. The scoped Cloudscape theme experiment at dced5532 aligned glyphs but changed the dark input background from rgb(22, 29, 38) to white at 390 and 1280 px.

## Steps to Reproduce
1. Connect Studio to a fresh local emulator and open IAM, Policies, Create policy.
2. Enter JSON with two equally indented keys of equal length such as "iiii" and "WWWW". Compare the positions of their colons in the published Textarea after #537 removes the override.
3. Switch between light and dark mode and compare the field colors with the other inputs.

## Expected
- Create policy and the inline, trust and managed policy editors display equal-width characters through a published Cloudscape API.
- The editor follows the area's light and dark modes. Its formatting, copy, keyboard and verbatim submission behavior stays intact.

## Out of scope
Policy viewers, changes to policy validation, and changes to AWS requests.
