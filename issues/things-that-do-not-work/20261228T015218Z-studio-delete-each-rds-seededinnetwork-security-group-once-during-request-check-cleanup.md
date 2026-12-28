Issue-Id: 902
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|rds.seeded-in-network|duplicate-security-group-cleanup
Issue-Check-Ids:
Issue-Commit: bc7e36a33c55cf089208b83d49897237042f7ce4

# Delete each RDS seededInNetwork security group once during request check cleanup

> Identified against commit `bc7e36a33c55cf089208b83d49897237042f7ce4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Five Studio RDS request checks pass but their cleanup calls EC2 DeleteSecurityGroup twice for one group.
The direct local emulator accepts the first deletion and rejects the second. The network and database
fixtures in tests/integration/studio/services/rds/rds-requests.ts:327–335 share a prefix.
Both disposers claim the group (rds.ts:629–639 and choices.ts:109–122).

## Evidence

The focused run on the commit above passed 93 RDS checks. In output/integration/logs/studio.rds-request-choices.log
the direct EC2 deletion at 1.676s returned 200 and the next at 1.681s returned 400.
The logs of the other four checks below each show the same pair. No resource leak was observed.

## Steps to Reproduce

1. In the main checkout run `.pm/bin/pm-check <worktree> --checks studio.rds-request-choices studio.rds-request-create-and-act-on-an-instance studio.rds-request-modify-an-instance studio.rds-request-cluster-from-create-to-delete studio.rds-request-cluster-snapshots` with the registered worktree path.
2. In that worktree inspect each check's output/integration/logs/<check-id>.log for DeleteSecurityGroup.

## Expected

Each fixture security group is deleted once, successfully, after the databases that use it are removed.
All five checks retain their existing request assertions and pass.

## Out of scope

Product behavior, emulator responses, and the separate network fixtures added by issue 579.
