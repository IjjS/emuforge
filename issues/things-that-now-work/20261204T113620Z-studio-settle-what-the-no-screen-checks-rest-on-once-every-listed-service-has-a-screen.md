Issue-Id: 771
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|no-screen-example|last-service
Issue-Check-Ids: studio-unit:src/providers/aws/services-collect.test.ts studio-unit:src/providers/aws/area/screens.test.ts studio.home-providers-line-counts-services-with-a-screen
Issue-Commit: 4af58c43b7ac249b11925a5e5cbf66424c4e869e

# Settle what the no-screen checks rest on once every listed service has a screen

> Identified against commit `4af58c43b7ac249b11925a5e5cbf66424c4e869e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Studio's checks that need "a service without a screen" open one shared example: `NO_SCREEN_SERVICE` in `tests/integration/studio/support/no-screen.ts` and `studio/src/test/no-screen.ts`. The rule in both files is that the requirement of the issue that gives the example its screens moves the example to another listed service without one. Issue 56 moved it from S3, and issue 76 moved it from Amazon Kinesis to Amazon Route 53.

With issues 74 (ECR) and 76 (Kinesis) on `main`, Route 53 is the last service Studio lists without a screen. Issue 77 gives Route 53 its screens, and its requirement will find no service to move the example to. Thirteen integration check files of no service and six unit test files rest on the example; they assert the area's "no screen yet" page, the side navigation of a service without a screen, and what the frame does on such a route.

What has to be settled, before or at the start of issue 77: what those checks rest on when no listed service lacks a screen (a state the product can still reach, such as an entry without a screen inside a service, or a service of the test build's own), or whether the "no screen yet" page of a whole service and its checks go once the state cannot be reached.

## Evidence
- `tests/integration/studio/support/no-screen.ts` and `studio/src/test/no-screen.ts` at this commit: the example is Amazon Route 53 (`/aws/route53`, `/aws/route53/hosted-zones`), "its issue (77) is not in work. The requirement of issue 77 moves the example again".
- On `main` at b549098b (issue 74 merged) the service folders under `studio/src/providers/aws/area/services/` that hold only `service.json` are `kinesis` and `route53`; with this issue's branch only `route53`.
- The integration files that use the example (`.pm/issue-76/requirement.md`, section 6): `aws-area-frame.spec.ts`, `aws-clients.spec.ts`, `aws-clients-cache.spec.ts`, `aws-clients-general.spec.ts`, `aws-landing.spec.ts`, `focus.spec.ts`, `frame.spec.ts`, `frame-logo.spec.ts`, `home.spec.ts`, `icons.spec.ts`, `languages.spec.ts`, `layers.spec.ts`, `shell.spec.ts`. The unit tests: `studio/src/app/app.test.tsx`, `frame.test.tsx`, `routes.test.tsx`, `studio/src/test/sdk-clients.test.ts`, `studio/src/providers/aws/services.test.ts`, `studio/src/providers/aws/area/area-layout.test.tsx`.
- `.pm/issue-76/decisions.md`, PM decisions, 2026-12-04: "Route 53 is the next service on the board and the last listed one without a screen, so the example will have nowhere to move: the plan files that as an issue at the close".

## Steps to Reproduce
1. On `main` with issues 74 and 76 merged, list the folders under `studio/src/providers/aws/area/services/` that hold no screen: only `route53`.
2. Give Route 53 a first screen (issue 77).
3. Every check that opens `NO_SCREEN_SERVICE` as a "no screen yet" page fails, and no listed service is left to move the example to.

## Expected
- The checks of the "no screen yet" state rest on something that stays without a screen when every listed service has one, or the state and its checks are removed with a recorded reason for each confirmed check.
- Both `no-screen.ts` files say what the example is and when, if ever, it moves.
- Issue 77 can give Route 53 its screens without leaving a check of no service failing.

## Out of scope
Route 53's screens (issue 77). The entry page of an entry without a screen inside a service that has screens, unless it is what the checks come to rest on.
