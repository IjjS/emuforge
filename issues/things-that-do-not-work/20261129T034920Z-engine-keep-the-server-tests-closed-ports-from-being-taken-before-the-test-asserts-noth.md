Issue-Id: 707
Issue-Severity: MEDIUM
Issue-Module: engine
Issue-Kind: bug
Issue-Source: plan
Issue-Key: engine|server-tests.closed-port|port-taken-before-the-assert
Issue-Check-Ids:
Issue-Commit: d8d7a96adbb8d2daa78f10e942872ef6c3345b9c

# Keep the server tests' closed ports from being taken before the test asserts nothing listens there

> Identified against commit `d8d7a96adbb8d2daa78f10e942872ef6c3345b9c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The fast check of unit `s11` of issue 86, a Studio-only unit that changes no engine file, failed its step
`engine-test` on one test of `engine/crates/emuforge-server/tests/config.rs`,
`serve_without_studio_and_an_allowed_name_warns_it_has_no_effect_and_serves_the_engine`, with the panic
"something listens on the Studio port" (`config.rs:1010`). The same check, run again on the same commit with nothing
changed, passed.

The test takes its Studio port from `closed_ports()` (`config.rs:922`): it binds port 0, reads the number and drops
the listener, and later asserts that a connection to that port is refused. Between the two any process of the
machine may be given the port and listen on it; on 2026-11-29 three worktrees were running their fast checks and
servers at the same time. This is the same class as issue 576 (a free port taken between the pick and the bind,
fixed for `free_port()`), on the other helper: a port meant to stay closed. Every test that asserts a port of
`closed_ports()` is closed can fail the same way on a busy machine, a developer's or GitHub Actions'.

## Evidence

- `/Users/injae/Documents/GitHub/emuforge-86-s11/output/checks/2026-11-29T123159.json`: `engine-test` `failed`, every
  Studio step passed; `2026-11-29T123743.json` on the same head: passed. The first run's log was overwritten by the
  second; the worker read it before and reported it word for word: `thread
  'serve_without_studio_and_an_allowed_name_warns_it_has_no_effect_and_serves_the_engine' panicked at
  crates/emuforge-server/tests/config.rs:1010:17: something listens on the Studio port; test result: FAILED. 50
  passed; 1 failed`.
- `config.rs:922-926`: `closed_ports()` binds port 0 and drops the listeners at once; `config.rs:1008-1011` asserts
  `TcpStream::connect((LOCALHOST, studio))` fails.

## Steps to Reproduce

1. Run `cargo test -p emuforge-server --test config` repeatedly while other processes on the machine bind ephemeral
   loopback ports (several engines, Studio servers or emulators starting).
2. Now and then the test above panics with "something listens on the Studio port".

## Expected

- The test passes whatever other processes of the machine bind meanwhile: a port it asserts closed cannot be given to
  another process between the pick and the assertion (or the assertion does not depend on a port the test does not
  hold).
- `engine-test` of a fast check fails only for a fault of the engine.

## Out of scope

`free_port()`'s pick and bind (issue 576, closed). Any change to `serve` itself.
