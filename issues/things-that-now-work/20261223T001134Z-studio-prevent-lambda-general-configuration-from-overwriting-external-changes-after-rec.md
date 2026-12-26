Issue-Id: 850
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|lambda.general-configuration|stale-save
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/lambda/components/edit-general-dialog.test.tsx studio-unit:src/providers/aws/area/services/lambda/pages/function-tags-role.test.tsx studio.lambda-request-general-description studio.lambda-request-general-memory studio.lambda-request-general-timeout studio.lambda-request-general-description-memory studio.lambda-request-general-description-timeout studio.lambda-request-general-memory-timeout studio.lambda-request-general-unchanged studio.lambda-request-general-storage
Issue-Commit: c53d7e12f9da5a1826a2b81e3372ecc59fc108ca

# Prevent Lambda General configuration from overwriting external changes after reconnect

> Identified against commit `c53d7e12f9da5a1826a2b81e3372ecc59fc108ca`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A General configuration draft survives a browser reconnect. If the role is unchanged, saving a description also sends the opening memory and timeout, even after a fresh function read reports different values. A direct UpdateFunctionConfiguration with Description alone leaves those fields untouched.

## Evidence
The reconnect captures in emuforge-530/output/captures/final5-offline show draft retention. The overwrite risk follows from the request construction in studio/src/providers/aws/area/services/lambda/components/edit-general-dialog.tsx:45–49,143–150. The captures do not exercise a concurrent write.

## Steps to Reproduce
1. On the local emulator create a Lambda execution role and an active function with 128 MB of memory.
2. Open its Configuration tab in Studio. Edit General configuration and change only Description.
3. Take the browser offline. From another local client change the function's memory to 256 MB with UpdateFunctionConfiguration and wait for the update to settle.
4. Reconnect the browser, wait for verification, save the draft and inspect MemorySize with GetFunction.

## Expected
Saving the description preserves the externally set 256 MB or reports a conflict before overwriting it. A successful save shows the settled description and memory.

## Out of scope
Role-only saves, changes to the emulator and conflict handling in other editors.
