Issue-Id: 743
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|integration-tests|prune-browser-checks-no-service
Issue-Check-Ids:
Issue-Commit: da59a06259fddb8d3f3aa33fcefbb8c8c1b868cf

# Sort the browser checks of no service: keep the frame's and the safety checks, move or remove the rest

> Identified against commit `da59a06259fddb8d3f3aa33fcefbb8c8c1b868cf`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

One part of issue 731, split by the pm on 2026-11-30 when issue 730 reached `main` (da59a062), as issue 731's file
says. The checks of no service (87 browser checks: the area's frame, the navigation, the connections, the brand, focus, the clients) are sorted by the rule issue 730 set (`studio/references/test-criteria.md`: the three
kinds of scenario, their form, the search of readings; `tests/integration/AGENTS.md`, "Request checks"), with
Lambda as the pattern (`.pm/archive/730/report.md`): a core scenario stays a browser check (owner, 2026-11-30:
listing, creating, changing and deleting reflected in the emulator, and the safety checks); whether a request holds
against the emulator becomes a request check; what a unit test holds, or what asserts the emulator's own limits,
messages or formats word for word, is removed with its reason. The owner decided that a confirmed check outside the
core scenarios is removed under this rule with no decision asked check by check. Many of these are the safety checks and the frame's own, which stay browser checks; sort them last, when the services' groups have shown what the request layer holds.

## Evidence

`pm-check . --list` at `da59a062`: `integration checks: 98 engine, 28 request, 533 browser; of them 71 of the
tier full, 2 on request`. Issue 730's whole check: Lambda's 28 request checks took 77 s in sum, its nine kept
browser checks 56 s. Issues 730 and 731.

## Steps to Reproduce

1. `pm-check <worktree> --list`, and the services' manifest rows beside their unit tests.

## Expected

Each service of this part keeps its core scenarios as browser checks, its request checks run in the request stage,
and nothing a removed check covered is left uncovered without a recorded reason. The checks of the tier `full` are
not touched.

## Out of scope

The other parts of issue 731. The request layer and the rules (issue 730). The engine's checks. The tier `full`.
