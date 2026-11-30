Issue-Id: 731
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|integration-tests|prune-browser-checks-per-service
Issue-Check-Ids:
Issue-Commit: 353c7d6aaea6d2ae22034a5190b1f74a82c8fa59

# Reduce each service's browser checks to its core scenarios, moving request checks to the browserless layer

> Identified against commit `353c7d6aaea6d2ae22034a5190b1f74a82c8fa59`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Follows issue 730 and waits for it. Each service's browser checks are reduced to its core scenarios (owner,
2026-11-30: listing, creating, changing and deleting reflected in the emulator, and the safety checks). A check of
whether a request holds against the emulator moves to the browserless layer of issue 730; a check that a unit test
already covers, or that asserts the emulator's own limits, messages or formats word for word, is removed.

The owner decided on 2026-11-30 that a confirmed check outside the core scenarios is removed under this rule, with
no decision asked check by check; each removal is listed with its reason (moved, covered by which unit test, or the
emulator's own behaviour).

The services are too many for one review and one whole check: when issue 730 has set the pattern, the pm splits this
issue by groups of services (three or four issues), the services with the most checks first (S3 71, Lambda 54 if
not done in issue 730, Secrets Manager 33, IAM 32, Cognito 30, the 185 checks of no service).

## Evidence

`tests/integration/manifest.jsonl` and `tests/integration/studio/services/*/manifest.jsonl`: 572 browser checks at
`353c7d6a`. Issue 730.

## Steps to Reproduce

1. Count a service's manifest rows and time its checks with `pm-check <worktree> --checks <ids>`.

## Expected

Each service keeps its core scenarios as browser checks, its request checks run in the browserless layer, and
nothing a removed check covered is left uncovered without a recorded reason. The integration step of a whole check
takes about a third of its time today (the pm's estimate: 33 minutes to about 10).

## Out of scope

The layer itself and the rules (issue 730). The engine's integration checks.
