Issue-Id: 740
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|integration-tests|prune-browser-checks-iam-cognito-ec2-vpc-rds-ecs
Issue-Check-Ids: studio.cognito-request-create-and-delete-a-client studio.cognito-request-create-and-delete-a-user studio.cognito-request-create-and-delete-a-user-pool studio.cognito-request-list-and-read-clients studio.cognito-request-list-user-pools studio.cognito-request-list-users studio.cognito-request-read-a-user-pool studio.cognito-request-read-and-change-a-user studio.cognito-request-update-a-client studio.cognito-request-update-a-user-pool studio.cognito-request-user-attributes studio.ec2-request-area-network-choices studio.ec2-request-attach-and-detach-a-volume studio.ec2-request-change-an-instance studio.ec2-request-key-pairs studio.ec2-request-launch-and-act-on-an-instance studio.ec2-request-launch-choices studio.ec2-request-list-and-read-instances studio.ec2-request-security-group-rules studio.ec2-request-security-groups studio.ec2-request-volumes studio.ecs-request-clusters studio.ecs-request-create-update-and-delete-a-service studio.ecs-request-definition-choices studio.ecs-request-list-and-read-services studio.ecs-request-register-a-task-definition studio.ecs-request-run-and-stop-a-task studio.ecs-request-task-definitions studio.ecs-request-task-logs studio.ecs-request-task-whose-command-ends studio.iam-request-caller-account studio.iam-request-create-a-role studio.iam-request-delete-a-policy studio.iam-request-delete-roles studio.iam-request-list-policies studio.iam-request-list-roles-pages studio.iam-request-list-roles-what-a-row-holds studio.iam-request-list-roles-with-a-filter studio.iam-request-policy-versions studio.iam-request-read-a-policy studio.iam-request-read-a-role studio.iam-request-role-permissions studio.iam-request-update-a-role studio.iam-request-update-a-trust-policy studio.rds-request-choices studio.rds-request-cluster-from-create-to-delete studio.rds-request-cluster-snapshots studio.rds-request-create-and-act-on-an-instance studio.rds-request-list-and-read-instances studio.rds-request-modify-an-instance studio.rds-request-operate-a-cluster studio.vpc-request-associate-and-disassociate-a-subnet studio.vpc-request-create-and-delete-a-route-table studio.vpc-request-create-and-delete-a-vpc studio.vpc-request-create-change-and-delete-a-subnet studio.vpc-request-internet-gateway-lifecycle studio.vpc-request-list-and-read-internet-gateways studio.vpc-request-list-and-read-route-tables studio.vpc-request-list-and-read-subnets studio.vpc-request-list-vpcs studio.vpc-request-read-a-vpc studio.vpc-request-route-target-choices studio.vpc-request-routes
Issue-Commit: da59a06259fddb8d3f3aa33fcefbb8c8c1b868cf

# Reduce the browser checks of IAM, Cognito, EC2, VPC, RDS and ECS to their core scenarios

> Identified against commit `da59a06259fddb8d3f3aa33fcefbb8c8c1b868cf`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

One part of issue 731, split by the pm on 2026-11-30 when issue 730 reached `main` (da59a062), as issue 731's file
says. The checks of IAM (32 browser checks), Cognito (30), ECS (22), RDS (22), EC2 (21) and VPC (11) are sorted by the rule issue 730 set (`studio/references/test-criteria.md`: the three
kinds of scenario, their form, the search of readings; `tests/integration/AGENTS.md`, "Request checks"), with
Lambda as the pattern (`.pm/archive/730/report.md`): a core scenario stays a browser check (owner, 2026-11-30:
listing, creating, changing and deleting reflected in the emulator, and the safety checks); whether a request holds
against the emulator becomes a request check; what a unit test holds, or what asserts the emulator's own limits,
messages or formats word for word, is removed with its reason. The owner decided that a confirmed check outside the
core scenarios is removed under this rule with no decision asked check by check.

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
