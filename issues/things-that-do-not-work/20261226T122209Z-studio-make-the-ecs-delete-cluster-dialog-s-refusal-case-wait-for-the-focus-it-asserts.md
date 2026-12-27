Issue-Id: 878
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: worker
Issue-Key: studio|ecs.delete-cluster-dialog-test|focus-race
Issue-Check-Ids:
Issue-Commit: 35ec47a038b577d4bc6deaad450f1a7ca1cf5ab7

# Make the ECS delete cluster dialog's refusal case wait for the focus it asserts

> Identified against commit `35ec47a038b577d4bc6deaad450f1a7ca1cf5ab7`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The case "refused with ClusterContainsTasksException → stays open with the sentence, code and message; no delete told"
of `studio/src/providers/aws/area/services/ecs/components/delete-cluster-dialog.test.tsx` failed in a full unit run and
passed in another run with the same dialog and test files. It finds the refusal's group and asserts on the next line
that the group has focus. The product moves that focus in an effect of `DialogRefusal`
(`studio/src/providers/aws/area/components/dialog-refusal.tsx`), which React runs after the group is in the document.
The probable cause, read from the code and not reproduced, is that the case asserts between the two. Nothing found so
far says that a user misses the focus. An intermittent failure fails the check of whichever branch meets it.

## Evidence

- Failed: `pm-check` of `feat/166-s1` at `35ec47a0`, `studio-unit`, 1 failed and 17603 passed. The log is
  `output/logs/check-studio-unit-35ec47a0.log` in the worktree `emuforge-166-s1`. At line 111, `expect(alert).toHaveFocus()`
  received the dialog's "Close dialog" button, which has focus from the dialog's opening. The group already held the whole
  refusal.
- Passed: `pm-check` of the same branch at `3da2f51a`, where the file's 5 cases passed. The file alone at `35ec47a0`
  passed 3 runs of 3.
- The branch changes no file under `services/ecs/`, `area/components/` or `src/test/`.

## Steps to Reproduce

Intermittent: seen once in two full runs, and never in the file alone.

1. In `studio/`, run the whole unit suite, `bun run test:unit`, through `pm-test run vitest`.
2. Read the result of the case named above.

## Expected

- The case waits for the refusal's group to have focus, and still fails when the dialog never moves focus to it.
- If tracing shows that the dialog itself can leave focus on "Close dialog" after a refusal, the dialog is fixed instead.

## Out of scope

The focus of a pending confirmation action (#838), and the wording and behavior of the dialog.
