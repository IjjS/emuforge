Issue-Id: 747
Issue-Severity: HIGH
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|hc-terminals|tools-of-the-interactive-shell-not-on-path
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 88e2058c7b380ca0847cd35ce6e0b4fdc4f5e795

# Make a check started in an hc terminal find the tools the owner's shell has (bun)

> Identified against commit `88e2058c7b380ca0847cd35ce6e0b4fdc4f5e795`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Since issue 746 every pane and every check runs in an `hc` terminal. A program `hc` starts is started directly, not
through the owner's interactive shell, so it has the `PATH` of the `hc` service and not what `~/.zshrc` adds. On
this machine `bun` is installed under `~/.bun/bin`, which only `~/.zshrc` puts on `PATH`. `pm-check` runs
`bun install --frozen-lockfile` and the other Studio steps by the bare name `bun`, and `tests/integration/run`
looks for `bun` on `PATH`, so in an `hc` terminal the Studio steps and every integration check end in an error
before anything is checked. The first whole check of `main` after issue 746 (2026-12-04, started on
`EVENT emulator-image refreshed 1.0.828 -> 1.0.1036`) ended this way: nothing of Studio or of the integration suite
was checked against emulator 1.0.1036.

The same holds for every pane `pm-pane` opens and for the check terminal a pane's `pm-check` starts, so no unit of
a Studio issue can pass its fast check, and no issue branch its whole check, until this is fixed. `cargo`, `node`
and `docker` are found (their folders are on the service's `PATH`); `bun` is the one tool seen missing, but the
fault is the class: a tool a check needs that only the interactive shell's profile puts on `PATH`.

## Evidence

- `.pm/run/main-check-20261204-studio-install.log`: `[Errno 2] No such file or directory: 'bun'`,
  `bun install --frozen-lockfile exited with status 127`.
- `.pm/run/main-check-20261204-last.json`: `NOT PASSED commit=88e2058c7 scope=main failed=['studio-install',
  'integration']`; `studio-install error 0.0s`, `integration error 1.4s`, 608 checks in error, each
  `bun is not on PATH` (`output/logs/check-integration.log` of the main checkout at that run).
- `hc exec 'command -v bun'` answers nothing (exit 1); `hc exec 'echo $PATH'` holds neither `~/.bun/bin` nor any
  other folder that `~/.zshrc` adds. `bun` is at `~/.bun/bin/bun`.

## Steps to Reproduce

1. `hc exec 'command -v bun'`: no path, exit 1.
2. From an `hc` terminal in the main checkout, `.pm/bin/pm-check .`: `studio-install` ends in an error at once and
   the integration step reports every check as `bun is not on PATH`.

## Expected

- `pm-check` started from an `hc` terminal (the `pm`'s, a pane's) runs its Studio steps and the integration suite
  with `bun` found, on this machine as it is set up, with nothing for the owner to change in the `hc` service.
- A pane opened by `pm-pane` finds `bun` for the direct tests the shared rules allow it (`pm-test run vitest …`).
- When a tool a check needs is still not found, the check says so once, before its first step, naming the tool and
  where it looked, instead of one error line per check.
- No key, certificate or other secret of the owner's shell profile is read into a pane or printed by this change.

## Out of scope

- The checks themselves and the workflows on GitHub Actions, which install their own tools.
- The whole check of `main` against emulator 1.0.1036: the `pm` runs it again once this is merged.
