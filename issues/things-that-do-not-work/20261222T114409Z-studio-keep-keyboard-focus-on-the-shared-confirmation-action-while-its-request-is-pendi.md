Issue-Id: 838
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.confirm-name-dialog|pending-focus
Issue-Check-Ids:
Issue-Commit: fc305c60207a5f0f90a0569a251aa8c1447ac60c

# Keep keyboard focus on the shared confirmation action while its request is pending

> Identified against commit `fc305c60207a5f0f90a0569a251aa8c1447ac60c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

When a keyboard user submits the shared ConfirmNameDialog, Chromium drops focus from the action to the document body during the request. The AWS area requires the pending action to keep focus and the dialog to contain it (studio/references/aws-area.md, lines 285–288).

## Evidence

The #103 s2 Chromium run with the shared dialog recorded {"focused":false,"disabled":true,"activeTag":"BODY"} in emuforge-103-s2/output/logs/s2-browser-delete-pending-before.log. AppSync now uses its own dialog. The shared component in studio/src/providers/aws/area/components/confirm-name-dialog.tsx still disables the focused button when pending, including for the Logs delete dialog.

## Steps to Reproduce

1. In Chromium, open Studio against a fresh local emulator and create a CloudWatch Logs log group named focus-test with deletion protection off.
2. Open its delete dialog, enter focus-test and tab to Delete.
3. Hold the browser's DeleteLogGroup request to the loopback engine, press Space and inspect document.activeElement while the request is pending. Release the request.

## Expected

The focused confirmation button retains focus throughout the pending request. Repeated activation sends no second request.

## Out of scope

Service-specific dialogs, changes to confirmation wording and changes to deletion semantics.
