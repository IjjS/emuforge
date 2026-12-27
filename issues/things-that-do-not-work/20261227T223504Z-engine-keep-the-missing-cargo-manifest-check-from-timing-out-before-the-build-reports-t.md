Issue-Id: 897
Issue-Severity: HIGH
Issue-Module: engine
Issue-Kind: bug
Issue-Source: plan
Issue-Key: engine|product-start-no-build|compose-timeout
Issue-Check-Ids: engine.product-start-fails-when-the-image-does-not-build
Issue-Commit: d65405e42f8875a4be8189208828a7f5fb9d060c

# Keep the missing Cargo manifest check from timing out before the build reports the error

> Identified against commit `d65405e42f8875a4be8189208828a7f5fb9d060c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The product start check removes engine/Cargo.toml from a scratch copy and expects Compose
to report that missing file. The start command timed out before the check could verify the
error. The cleanup command also timed out. This blocked the whole check of #176.

## Evidence

In emuforge-176, `output/checks/2026-12-28T073436.json` and `output/logs/check-integration.log:1771`
record the only failure. In `output/integration/logs/engine.product-start-fails-when-the-image-does-not-build.log`,
the last build output was step 23 running the Studio build. The start command exceeded 300 seconds
and Compose down with volume removal exceeded 60 seconds. The verdict came at 677.171 seconds.
No missing-manifest diagnostic appeared. The normal product image built successfully in the same
run (`output/logs/integration-product-build.log`). The cause of the delay is unknown.

## Steps to Reproduce

1. From the main checkout, run `.pm/bin/pm-check <worktree>` for a worktree with the full Studio and integration scope.
2. Inspect the start and cleanup results for the missing-manifest case in
   `tests/integration/studio/product-failures.spec.ts:199`. The delay may be intermittent.

## Expected

- The start command exits nonzero within its bound and the build error names Cargo.toml.
- No project container, network, volume or product image remains and cleanup finishes within its bound.

## Out of scope

Firehose functionality and unrelated product start cases.
