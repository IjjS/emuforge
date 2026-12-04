Issue-Id: 748
Issue-Severity: HIGH
Issue-Module: harness
Issue-Kind: bug
Issue-Source: finder
Issue-Key: harness|pm-pane.registry|hc-ls-gives-no-labels
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 3a7c48e069b78d9143c7a1d68ab4d8275626a43b

# Read the pane registry where hc gives the labels, so live panes are listed, counted, reset and closed

> Identified against commit `3a7c48e069b78d9143c7a1d68ab4d8275626a43b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Since issue 746 the registry of panes is the `pm.*` labels of the `hc` terminals. `_pmlib.terminals()` reads it
from `hc ls --json --label pm.project=emuforge` and `terminal_entry()` keeps a terminal only when the record's
`labels` say it is this project's. With `hc` 0.1.23, the version on this machine, a record of `hc ls --json` holds
`address`, `agent`, `cwd`, `name`, `parent`, `state`, `status` and `turn`, and no `labels`; only `hc get <terminal>`
gives them. So every record is dropped and the registry reads as empty while panes are live.

What follows from it, each seen on 2026-12-04 with four plan panes and one harness-engineer pane live:
`pm-pane list` prints `live panes 0/24` and no row; `pm-pane close i747-harness-engineer-h1` answers
`nothing to close` and the pane stays; `pm-archive 747 --yes` closed no pane. Not tried but read from the same
function: `pm-pane reset` cannot find its pane, the limits of 16 worker panes and 24 panes count nothing, and
whatever else asks `terminals()` (the memory event's top pane, a plan's own panes) sees none.

## Evidence

- `hc --version`: `hc 0.1.23`. `hc ls --label pm.project=emuforge` (JSON when piped): no `labels` key in any
  record. `hc get t59`: `labels` with `pm.project`, `pm.root`, `pm.issue`, `pm.role` and the rest.
- `.pm/bin/_pmlib.py`, `terminal_entry()` and `terminals()` at `3a7c48e0`.
- `.pm/run/events.log` of 2026-12-04: `pane new` lines of `i680-plan`, `i74-plan`, `i76-plan`, `i741-plan` and
  `i747-harness-engineer-h1`, and no `pane close` line after `archive 747`.

## Steps to Reproduce

1. With a pane live, `.pm/bin/pm-pane list`: `live panes 0/24`, no row.
2. `.pm/bin/pm-pane close <its name>`: `nothing to close`.

## Expected

- `pm-pane list` shows every live pane of this checkout with its labels' values and counts them; `pm-pane close`
  and `pm-pane reset` find a pane by its name; the pane limits count the live panes.
- The registry is read in a way that holds on the `hc` of this machine, and when a record lacks what the registry
  needs the script says so instead of reading the registry as empty.
- A terminal of another project or another checkout is still never listed, reset or closed.

## Out of scope

- What `hc` itself prints. The pane `i747-harness-engineer-h1`, left live by this fault: the `pm` closes it once
  this is merged.
