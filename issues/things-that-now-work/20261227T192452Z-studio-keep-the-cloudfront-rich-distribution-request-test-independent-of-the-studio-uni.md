Issue-Id: 896
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|cloudfront.distribution-form|rich-request-timeout
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/cloudfront/editor/distribution/form.test.tsx
Issue-Commit: c7ef4eb18bb256d664287a526face19213531919

# Keep the CloudFront rich distribution request test independent of the Studio unit time limit

> Identified against commit `c7ef4eb18bb256d664287a526face19213531919`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

One unit case of the CloudFront distribution editor, "composes all configured sections into a rich untagged
request with exact quantities" (`studio/src/providers/aws/area/services/cloudfront/editor/distribution/form.test.tsx:410`),
ran for 36,944 ms in a whole Studio unit run and was stopped by the 30,000 ms limit of a case. Every other case
of that run passed. The file is the same on `main`; the run was the whole check of issue 176, which changes
nothing of CloudFront, so the failure is `main`'s and holds that issue's merge.

The case passed in the runs before it, on this machine and on GitHub Actions, so how long it takes follows the
machine's load. A case that passes or fails by the load is a check that rests on time, which the test policy
does not allow: the case has to end well inside the limit whatever else runs, by doing less work in one case,
not by a longer limit or a second run.

This is the same finding as issue 895, which the plan of issue 176 filed on `feat/176`; that file is not on
`main`, so this one stands for it and 895 is withdrawn on its branch.

## Evidence

- `.pm/run/evidence/feat176-16017635-studio-unit-cloudfront-timeout.log`: the failing lines of the Studio unit
  step of the whole check of `feat/176` at `16017635` (1 failed, 20,125 passed, 1,742 s for the step).
- `studio/src/providers/aws/area/services/cloudfront/editor/distribution/form.test.tsx:410-…` at
  `c7ef4eb1`: the case opens Create, fills it, adds an origin, an origin group, a path behavior and the general
  settings in one render before it reads the one request.

## Steps to Reproduce

1. In `studio/`, run the whole unit suite (`bun run test:unit`) while other checks run on the machine.
2. Read the time of the case above; under load it passes 30,000 ms and the run fails.

## Expected

The case, or the cases that replace it, verify the same complete untagged `CreateDistribution` request (every
configured section and its exact quantities) and take a small part of the limit in a whole run under load. First
find what the time goes to (measure the case alone and in the suite). No assertion of the request is lost.

## Out of scope

The limit of a case and any other global setting of the unit run, a second run, CloudFront product behavior that
the measurement does not show to be at fault, and the Firehose screens.
