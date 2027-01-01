Issue-Id: 898
Issue-Severity: HIGH
Issue-Module: engine
Issue-Kind: bug
Issue-Source: finder
Issue-Key: engine|product-start-no-build|compose-timeout
Issue-Check-Ids: engine.product-start-fails-when-the-image-does-not-build
Issue-Commit: 7eed28b4ffdf54beb21c2344f0d206ce72bbbe52

# Keep the product start check for an image that does not build independent of how long a build takes

> Identified against commit `7eed28b4ffdf54beb21c2344f0d206ce72bbbe52`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The integration check `engine.product-start-fails-when-the-image-does-not-build`
(`tests/integration/studio/product-failures.spec.ts:199`) removes `engine/Cargo.toml` from a scratch copy of
the product and expects `docker compose up -d --build` to end with a build error that names the file. In the
whole check of issue 176 the command was stopped at its 300 s bound while the image build was still in the
Studio build step, before the build reached the step that needs the manifest; `docker compose down -v` then
passed its 60 s bound too, and the verdict came after 677 s. Every other check of that run passed, the product
image itself built in the same run, and issue 176 changes nothing of the engine, the product image or this check,
so the failure is `main`'s and holds that issue's merge.

The check's result follows how long the build takes before it meets the missing file, and so the machine's
load: a check that rests on time, which the test policy does not allow. It has to meet the build error without
first waiting for work the error does not depend on, not get a longer bound or a second run.

This is the same finding as issue 897, which the plan of issue 176 filed on `feat/176`; that file is not on
`main`, so this one stands for it and 897 is withdrawn on its branch.

## Evidence

- `.pm/run/evidence/feat176-d65405e4-product-start-no-build-timeout.log`: the timed lines of the check's log in
  the whole check of `feat/176` at `d65405e4` (last build output: step 23, `tsc -b --noEmit && vite build`; up
  stopped at 300.9 s, down at 360.9 s, verdict at 677.2 s; no line names `Cargo.toml`).
- Open issues 43 and 48 name earlier single failures of product checks under load; neither lists this check.

## Steps to Reproduce

1. Run the whole check of a worktree with Studio and integration in scope while other checks run on the machine.
2. Read the check above in `output/logs/check-integration.log`; under load its start passes 300 s.

## Expected

- The check still shows that a product whose image cannot build does not start: the start command ends nonzero
  with the build's own error for the missing manifest, and no container, network, volume or image of the project
  remains.
- The time to that error does not include a build of what the error does not depend on, so the check ends well
  inside its bound under load. First find where the 300 s and the 60 s of the clean-up went.

## Out of scope

Longer bounds, a second try, the other product start checks, and the Firehose screens.
