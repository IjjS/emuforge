Issue-Id: 851
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|lambda.function-configuration|draft-lost-engine-unreachable
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/lambda/pages/function-tags-role.test.tsx studio-unit:src/providers/aws/area/services/lambda/pages/function-page.test.tsx studio-unit:src/providers/aws/area/services/lambda/pages/function-reservation.test.tsx studio-unit:src/providers/aws/area/services/lambda/pages/function-async-invocation.test.tsx
Issue-Commit: 934119d500d0c506291631d1de174962af9bbbac

# Keep Lambda configuration dialogs and drafts open while the engine remains unreachable

> Identified against commit `934119d500d0c506291631d1de174962af9bbbac`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
When Studio cannot reach the engine, a Lambda Configuration dialog briefly shows the refusal and then disappears with the user's draft. Studio's AppSync Delete GraphQL API dialog keeps its refusal and confirmation text during the same outage.

## Evidence
Issue 537 critique, .pm/issue-537/review-final-r4.md:38, with captures under emuforge-537/output/captures/final/r4-*. In three asynchronous invocation runs the focused refusal was present at 300 and 1200 ms and the dialog was gone at 3000 ms. Reserved concurrency and Add tag dialogs were present at 1 s and gone at 1.5 s. The AppSync comparison remained open past 3 s. These observations do not establish the cause.

## Steps to Reproduce
1. Create an execution role and an active function on a fresh local emulator. In Studio open the function's Configuration tab.
2. Open Edit asynchronous invocation and enter a maximum event age of 301 seconds.
3. Block requests to the local engine in the browser while leaving the Studio page loaded. Save and keep the engine blocked through the connection status update.
4. Restore connectivity and repeat with Set reserved concurrency and a value of 7, then with Add tag and a new key and value.

## Expected
- Each dialog stays open with the refusal and entered values when Studio reports the engine unreachable and while the outage persists.
- The user can still dismiss the dialog.

## Out of scope
General configuration overwrites after reconnect (#850), switching targets, and changes to Lambda requests or retry policy.
