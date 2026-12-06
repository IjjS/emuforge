Issue-Id: 796
Issue-Severity: MEDIUM
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|integration-run|port-not-free-for-the-next-check-on-ci
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 39d693608680f8fd73291879306faf146a88f051

# A Studio integration check on GitHub Actions starts while its port is still taken

> Identified against commit `39d693608680f8fd73291879306faf146a88f051`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push of `6107ee24` (the merge of issue 758, made on a branch that held
`main`, not behind it) failed in its step `integration`. One browser check, `studio.states-express-machine-start-shows-result`,
ended with the verdict `error` after 0.1 s: its environment found the port it was given, `127.0.0.1:42709`, still
taken (`EADDRINUSE`). No assertion failed; every other check of the run passed, and the run is not evidence of the
behavior the check covers. The whole check of `feat/758` passed locally on the same tree with the same checks.

The error is raised by `ensurePortFree` in `tests/integration/studio/support/net.ts`, called with no bound, so one
refusal ends the check. Issue 571 (closed) fixed the same sentence for the engine port of the check before; this is
either that fault again by another path or a port taken by something else on the runner. Two leads, neither
confirmed: the port number lies in Linux's range of ephemeral ports (32768-60999), so an outgoing connection of the
run may hold it for a moment; and issue 758 added an emulator and engine of its own for a request check
(`support/request-check.ts`, `support/request-engine.ts`), merged in the very push that failed.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/47605950183 (push `6107ee24`, conclusion `failure`, failed step
  `integration`). The step ran every service's checks (the push changed the shared `support/`).
- Failed steps' log, kept on the PM's machine: `.pm/run/ci-6107ee240.log`. Its failing lines:
  `studio: error   studio.states-express-machine-start-shows-result (0.1s)  EnvError: environment: 127.0.0.1:42709 is not free: listen EADDRINUSE: address already in use 127.0.0.1:42709`
  and `verdict error EnvError: environment: 127.0.0.1:42709 is not free: …`.
- The check before it, `studio.states-edit-definition-and-role`, passed in 1.9 s; the one after it passed.

## Steps to Reproduce

Not reproduced locally. Seen once, on the hosted Ubuntu runner, in the run above.

## Expected

A check's port is one nothing else of the run or of the runner can hold when the check starts, or the environment
waits for it within a bound, so a push run does not end `error` on a port.

## Out of scope

The Step Functions screens and the check's own assertions: nothing of them failed.
