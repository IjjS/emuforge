Issue-Id: 752
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|kms-rotate-key-first-on-demand-rotation|bug
Issue-Check-Ids: studio.kms-rotate-key
Issue-Commit: 82607d76c082235ddc2d821096767ac703c89833

# Make the KMS rotation check hold when the emulator lists a key's first on-demand rotation

> Identified against commit `82607d76c082235ddc2d821096767ac703c89833`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The browser check `studio.kms-rotate-key` (`tests/integration/studio/kms-settings.spec.ts`) failed in the whole
check of issue 741 on emulator 1.0.1036, at its first comparison, before the check pressed anything. Issue 741
changes no KMS path and nothing the check imports (its one shared path, `tests/integration/studio/support/sent-bodies.ts`,
is new and the KMS checks do not read it), so the fault is `main`'s.

The check rotates the seeded key once directly, opens the key's Rotation tab, and compares the Rotation history
table with a fresh direct `ListKeyRotations`. Its comment states the assumption it rests on: "the emulator lists a
key's rotations from its second on-demand rotation on", so after one direct rotation both sides are expected to be
empty. In the failed run the direct read held one rotation while the table, read when the tab opened, showed
"No completed rotations". Nothing on the screen reads the history again before the first comparison, so the poll
ran out its 10 s.

What is not known: whether the emulator now lists the first on-demand rotation always, or records it some time
after `RotateKeyOnDemand` answered, so that the screen's read fell before it and the direct read after it. The same
run's `studio.kms-request-rotation` passed. No second run was made (issue 569).

## Evidence

- Record: `emuforge-741/output/checks/last.json` (also `2026-12-04T160435.json`), commit `82607d76c`, scope `diff`,
  every service called, emulator 1.0.1036 commit `30f4cb8352199c0433fcbca55a4253bbb1cf4bfa`: integration failed,
  519 passed, 1 failed (`studio.kms-rotate-key`), 73 not run (71 of the full tier).
- Log: `emuforge-741/output/logs/check-integration.log` line 460:
  `studio: failed  studio.kms-rotate-key (10.2s)  Error: Settled Rotation history matches a fresh direct ListKeyRotations read`.
- Playwright context: `emuforge-741/output/integration/playwright/kms-settings-studio-kms-rotate-key/error-context.md`:
  `Received: {"expected": {"empty": [], "entries": [["December 4, 2026, 15:55:29 (UTC+09:00)", "On-demand"]]}, "shown": {"empty": ["No completed rotations"], "entries": []}}`,
  thrown at `kms-settings.spec.ts:39`. The page snapshot shows Automatic rotation "Disabled" and the button
  "Enable automatic rotation", so the failing call is the first `verify(false)` (line 41).

## Steps to Reproduce

1. On a checkout of `main` at `c3aecca3` or later, with emulator 1.0.1036:
   `.pm/bin/pm-check <checkout> --checks studio.kms-rotate-key`.
2. Read `output/checks/checks.json` and the Playwright context of the check. One failure was seen in one run; how
   often it fails is not measured.

## Expected

`studio.kms-rotate-key` passes on emulator 1.0.1036 whatever the moment the emulator lists the key's first
on-demand rotation: the check assumes nothing about how many rotations the emulator lists after the direct one, and
each comparison is made against a screen read that follows the state compared. If the trace shows the screen
itself keeps a stale history where a developer would expect the current one, that is fixed in the screen and held
by a unit test.

## Out of scope

- The other KMS checks, which passed in the same run.
- The reduction of browser checks of issue 741.
