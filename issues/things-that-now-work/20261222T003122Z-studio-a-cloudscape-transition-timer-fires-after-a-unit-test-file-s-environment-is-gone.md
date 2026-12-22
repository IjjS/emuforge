Issue-Id: 823
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|unit-run|cloudscape-transition-timer-fires-after-the-test-environment-is-gone
Issue-Check-Ids: studio/src/providers/aws/area/components/flashbar-teardown.test.tsx (cancels a replacement Flashbar entry and leaves an independent timeout live during cleanup on both real and fake clocks)
Issue-Commit: 13f19ab23e52389b42d33e1e2e925b36333d9804

# A Cloudscape transition timer fires after a unit test file's environment is gone and fails the run

> Identified against commit `13f19ab23e52389b42d33e1e2e925b36333d9804`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push of `13f19ab2` (the merge of issue 266, made on a branch that held
`main`, not behind it) failed in its step `studio-unit`. Every test passed (906 files, 13827 tests); the step ended
with exit code 1 because vitest caught one unhandled error during the run: `ReferenceError: window is not defined`,
raised from a timer of Cloudscape's internal transition component (`internal/components/transition/index.tsx:91`,
a `setState` in a `setTimeout`) that fired after the environment of the test file was torn down. Vitest names
`src/providers/aws/area/services/ec2/pages/key-pair-list-page.test.tsx` as the file that was running.

No assertion failed and nothing of issue 266 (SES) is in the trace. The whole check of `feat/266` passed locally on
the same tree, and the whole check of `main` at `5fc84a1f` passed the same day, so the fault shows by timing: a test
ends while a transition of a Cloudscape component it rendered is still pending. Whether only this file leaves such a
timer or others do too is not confirmed.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/50927250434 (push `13f19ab2`, conclusion `failure`, failed step
  `studio-unit`). Its step `services` selected every service: `studio/bun.lock` is shared by the services.
- Failed steps' log, kept on the PM's machine: `.pm/run/ci-13f19ab23.log`. Its failing lines:
  `Vitest caught 1 unhandled error during the test run.`,
  `Uncaught Exception ReferenceError: window is not defined` at `resolveUpdatePriority` (react-dom) from
  `Timeout._onTimeout node_modules/src/internal/components/transition/index.tsx:91:15`,
  `This error originated in "src/providers/aws/area/services/ec2/pages/key-pair-list-page.test.tsx" test file.`,
  `Test Files 906 passed (906)`, `Tests 13827 passed (13827)`, `Process completed with exit code 1.`
- Second run, the next push: https://github.com/IjjS/emuforge/actions/runs/50933269004 (push `68cd7c70`, the merge
  of issue 797, made behind `main` by 86 paths; conclusion `failure`, failed step `studio-unit`). The same error from
  the same timer, the same file named, `Test Files 910 passed (910)`, `Tests 13973 passed (13973)`, exit code 1.
  Log: `.pm/run/ci-68cd7c70e.log`. The step `integration` did not run in either run, so the merged result of issues
  266 and 797 has no run of its integration checks on GitHub Actions yet.
- The run of the push before them (`5fc84a1f`, run 50828714092) passed. `studio/bun.lock` gained only
  `@aws-sdk/client-sesv2` between the two; no version Cloudscape or React resolves to changed, and no test setup file.

## Steps to Reproduce

Not reproduced locally (the whole checks of `feat/266`, `feat/797` and `main` passed on this machine). On the hosted
Ubuntu runner it showed in two runs in a row, the two above: push `main` and read the step `studio-unit`.

## Expected

No test file of Studio leaves a pending Cloudscape transition timer when its environment is torn down (the test
waits for the transition to end, or unmounts what it rendered before it ends), so a unit run in which every test
passes does not fail on an error raised after a test.

## Out of scope

Hiding unhandled errors of the unit run as a whole (vitest's `dangerouslyIgnoreUnhandledErrors`); the EC2 key pair
screens' behavior and the SES screens: no assertion of them failed.
