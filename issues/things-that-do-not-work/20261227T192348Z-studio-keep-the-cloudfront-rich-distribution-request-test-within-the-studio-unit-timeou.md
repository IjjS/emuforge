Issue-Id: 895
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|cloudfront.distribution-form|rich-request-timeout
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/cloudfront/editor/distribution/form.test.tsx
Issue-Commit: 16017635c7c37f0985d4c93a4243d827472a9248

# Keep the CloudFront rich distribution request test within the Studio unit timeout

> Identified against commit `16017635c7c37f0985d4c93a4243d827472a9248`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The CloudFront distribution editor test for a rich untagged create request exceeded the 30-second
Vitest limit during the whole Studio suite. This blocked the whole check for #176. The test file
matches main. The timeout alone does not establish a wrong CloudFront request.

## Evidence

In the emuforge-176 worktree, `output/checks/2026-12-28T042336.json` lists only the Studio unit
step as failed. In `output/logs/check-studio-unit.log`, Vitest reported 36,944 ms and a 30,000 ms
timeout for “composes all configured sections into a rich untagged request with exact quantities”
at `studio/src/providers/aws/area/services/cloudfront/editor/distribution/form.test.tsx:410`.
The other 20,125 tests passed.

## Steps to Reproduce

1. In a Studio worktree with dependencies installed, run `bun run test:unit` from `studio/`.
2. Inspect the distribution form case above in the full suite. The timeout may depend on load.

## Expected

The case completes within the existing limit in the full suite and verifies the complete
untagged CreateDistribution request, including the configured sections and exact quantities.

## Out of scope

Firehose screens, changes to the global timeout and unrelated CloudFront tasks.
