Issue-Id: 741
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|integration-tests|prune-browser-checks-events-states-cloudwatch-apigateway-cloudformation
Issue-Check-Ids: studio.apigateway-request-change-a-rest-api studio.apigateway-request-change-a-v2-api studio.apigateway-request-create-and-delete-apis studio.apigateway-request-create-methods studio.apigateway-request-create-routes studio.apigateway-request-deploy-and-test studio.apigateway-request-lambda-permission studio.apigateway-request-list-apis studio.apigateway-request-list-apis-pages studio.apigateway-request-read-a-rest-api studio.apigateway-request-read-a-v2-api studio.cloudformation-request-list-stacks-pages studio.cloudwatch-request-alarm-history studio.cloudwatch-request-create-an-alarm studio.cloudwatch-request-edit-an-alarm studio.cloudwatch-request-list-alarms studio.cloudwatch-request-list-alarms-pages studio.cloudwatch-request-metric-choices studio.cloudwatch-request-read-an-alarm studio.cloudwatch-request-tags-and-delete studio.cloudwatch-request-topic-choices studio.cloudwatch-request-try-an-alarm studio.events-request-change-a-bus studio.events-request-create-a-rule studio.events-request-create-and-delete-a-bus studio.events-request-list-buses studio.events-request-list-buses-pages studio.events-request-list-rules studio.events-request-list-rules-pages studio.events-request-read-a-bus studio.events-request-read-a-rule studio.events-request-rule-targets studio.events-request-send-an-event studio.events-request-switch-and-delete-a-rule studio.events-request-target-choices studio.states-request-check-a-name-and-a-definition studio.states-request-create-a-machine studio.states-request-list-executions studio.states-request-list-machines studio.states-request-list-machines-pages studio.states-request-read-a-machine studio.states-request-role-choices studio.states-request-start-an-express-execution studio.states-request-start-and-read-an-execution studio.states-request-stop-and-redrive studio.states-request-tags-and-delete studio.states-request-update-a-machine
Issue-Commit: da59a06259fddb8d3f3aa33fcefbb8c8c1b868cf

# Reduce the browser checks of EventBridge, Step Functions, CloudWatch, API Gateway and CloudFormation to their core scenarios

> Identified against commit `da59a06259fddb8d3f3aa33fcefbb8c8c1b868cf`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

One part of issue 731, split by the pm on 2026-11-30 when issue 730 reached `main` (da59a062), as issue 731's file
says. The checks of EventBridge (23), Step Functions (21), CloudWatch (20), API Gateway (19) and CloudFormation (3) are sorted by the rule issue 730 set (`studio/references/test-criteria.md`: the three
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
