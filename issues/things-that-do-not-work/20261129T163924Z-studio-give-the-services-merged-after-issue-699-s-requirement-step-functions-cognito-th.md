Issue-Id: 718
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|aws-area.landing-page|services-merged-after-699
Issue-Check-Ids:
Issue-Commit: fb1153e752cc1383a76d57c1b9138c40e38f019a

# Give the services merged after issue 699's requirement (Step Functions, Cognito) their landing page

> Identified against commit `fb1153e752cc1383a76d57c1b9138c40e38f019a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Issue 699 gave every service that declared an introduction a landing page at its route `/aws/<service>` and
moved its list to the list's own path. A service that declares none keeps its pages, so a service merged on `main`
after issue 699's requirement (issue 86, Step Functions; issue 134, Cognito) still shows its list at its route and
has no landing page. Each such service declares its `INTRODUCTION`, registers its list at the list's own path only,
and its checks that open the route for the list open the list's path.

## Evidence

`.pm/issue-699/decisions.md`, PM decisions of 2026-11-29: "Services merged on `main` after this issue's requirement
get their landing page in a follow-up the plan files, not here." The 18 services with a landing page are
`LANDING_SERVICES` of `tests/integration/studio/support/aws-landing.ts`.

## Steps to Reproduce

1. With such a service merged, open its route (`/aws/states`, `/aws/cognito-idp`, as it registers them).
2. The list is shown at the route; there is no landing page.

## Expected

The route shows the service's landing page (its introduction and its parts under "Resource kinds"), the list is at
its own path, and `studio.aws-landing-every-declared-service-has-its-parts` holds the service. Its integration checks
that opened the route for the list open the list's path: one line each, through the service support's path constant.

## Out of scope

A landing page for a service without any screen, and a sub-service's own landing page.
