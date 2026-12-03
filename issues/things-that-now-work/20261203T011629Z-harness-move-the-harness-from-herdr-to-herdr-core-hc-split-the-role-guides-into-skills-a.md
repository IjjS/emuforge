Issue-Id: 746
Issue-Severity: HIGH
Issue-Module: harness
Issue-Kind: feature
Issue-Source: owner
Issue-Key: harness|terminal-backend|herdr-to-herdr-core
Issue-Check-Ids: none (harness issue, no kept guard shows it)
Issue-Commit: 97b35c5a53b110ee9728a721ae63f1ecb823ba5b

# Move the harness from herdr to herdr core (hc), split the role guides into skills, and split the stage documents and the state file

> Identified against commit `97b35c5a53b110ee9728a721ae63f1ecb823ba5b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The owner's decision of 2026-12-03. The harness drives its agents through `herdr` 0.9.5 (tabs, panes, an event
socket, `herdr agent …`). It moves to herdr core (`hc`, 0.1.23): terminals that stay alive, addressed by name and
labels, whose programs report their own status. Probed on this machine on 2026-12-02 (throwaway terminals, removed):
Claude Code and Codex both report `idle`, `working`, `done`, `blocked` (with kind and message) and a turn counter;
a first task given to `hc run` is run; a send to a working agent is queued, a send to a blocked one is refused
(exit 9); a child program's exit is typed into its parent agent as `<hc>t22 name exited (exit 3)…</hc>` and wakes
it; a child dies with its parent unless started with `--outlive-parent`; 24 terminals start in 0.08 s; one
`hc events --label` subscription carries every change with the terminal's whole record. `hc` gives no session id.

Why: two days of work (2026-11-29 and 30) lost hours to waits nobody ended (a check that ended while its worker
and its plan slept; panes waiting for a word that was logged and never delivered), the PM was woken about sixty
times by `EVENT silent` on panes that were not silent, and about 600 to 800 lines of the harness exist only to
work around herdr (screen scraping by each agent's screen grammar, the registry file and its races, the per-pane
event subscription, fixed sleeps, the adopt path).

With it, on the owner's word, three changes to how panes read and write, because the plans' context is filled by
documents and not by code (measured over 20 plan sessions of issues 730, 731, 740: stage documents read and
written 44%, integration tests 21%, guides 7%, product source 4%; 13% is a file read again in the same session):
the role guides become one skill per role, the large stage documents are split by unit, and the state file
becomes numbered entries of which only the newest is read.

The agreed design is in `.pm/issue-746/decisions.md` (Owner decisions and PM decisions): names and labels, the
commands, the reset, what is removed, the skills, the two file formats. Two parts, built at the same time:
`h1` the scripts, `h2` the guides and formats.

## Evidence

`.pm/archive/herdr/` (the harness as it was at `97b35c5a`: `bin/`, `skills-pm/`, `AGENTS.md`, `COMMIT`), kept on
the owner's word as the backup. `.pm/run/events.log` of 2026-11-29 and 30 (`EVENT silent`, "queued (PM blocked)",
`subscribe refused: pane … not found`). `hc --skill`, `hc <command> --help`, `hc schema`.

## Steps to Reproduce

1. `grep -rn "herdr" .pm/bin .agents AGENTS.md` lists every place.

## Expected

No script and no guide of the harness names `herdr`. A pane is an `hc` terminal named
`ef-i<issue>-<role>[-<unit>]` with the `pm.*` labels; `hc ls --label pm.project=emuforge` is the registry. A check
that ends wakes the one who started it. Each role reads its own skill and its brief. The stage documents of an
issue are split by unit, and a state file is read by its newest entry. The owner verifies it by use: the engineer
runs `pm-check` (the guards) and what its part says, and no trial issue is run for it.

## Out of scope

Session ids, the context measure and the cost per pane (`pm-cost`, `pm-tokens` keep working for what they can
still read; the owner takes them up when needed). A second machine. The limits' numbers. A pane only for writing
integration tests.
