Issue-Id: 880
Issue-Severity: MEDIUM
Issue-Module: engine
Issue-Kind: bug
Issue-Source: finder
Issue-Key: engine|product-form-check-ports|port-taken
Issue-Check-Ids: engine.product-allowed-host-opens-studio-through-one-port
Issue-Commit: 7d1e64471078221a74dea876e7a0220a576a15c8

# Keep a product form check from failing when Docker finds its chosen port already in use

> Identified against commit `7d1e64471078221a74dea876e7a0220a576a15c8`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

In the whole check of issue 877's branch the no-service check `engine.product-allowed-host-opens-studio-through-one-port` failed before it asserted anything: it chose the ports 57971 to 57974 for its Compose form, and `docker compose up` could not bind the Studio port, `127.0.0.1:57973`, because something on the machine already held it. Other checks and other issues' runs were active on the machine at the time. The check picks its ports before Docker binds them, so a port taken in between, or one Docker still holds from an earlier container, fails the check. The failure is not of the change under test.

## Evidence

- Whole check of `feat/877` on 2026-12-26, emulator 1.0.1399. The pm's copy of the check's log, not tracked: `.pm/run/evidence/877-engine.product-allowed-host-port-in-use-20261226.log`.

```
[   0.002s] form emuforge-app-57973: emulator port 57971, engine port 57972, studio port 57973, HOME /Users/injae, files direct, direct port 57974
Error response from daemon: failed to set up container networking: driver failed programming external connectivity on endpoint emuforge-app-57973-emuforge-1: failed to bind host port 127.0.0.1:57973/tcp: address already in use
[   6.458s] verdict failed Error: docker compose … up -d --build: exit code
```

- Related, not the same: the issue of 2026-12-06 on a Studio check on GitHub Actions that starts while its port is still taken, and the issue of 2026-11-29 on the server tests' closed ports.

## Steps to Reproduce

1. Not reproduced on demand. Run the product form checks while other checks' forms and emulators start and stop on the machine; the failure needs another holder of one of the four chosen ports at the moment Docker binds.

## Expected

- A product form check does not fail for a port another process holds when Docker binds: the support that starts the form finds out which process or container held the port and records it, and the ports are chosen so that two runs on one machine cannot be given the same ones (the way the other checks' ports are recorded and refused).
- No second try of the check itself (issue 569): the correction is in how the ports are chosen and held, not in running the check again.

## Out of scope

- The checks of the tier `full`.
