Issue-Id: 730
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: feature
Issue-Source: owner
Issue-Key: studio|integration-tests|browserless-request-layer
Issue-Check-Ids: studio.lambda-request-aliases studio.lambda-request-create-function-from-a-zip-file studio.lambda-request-create-function-name-held studio.lambda-request-create-function-with-the-default-role studio.lambda-request-delete-functions studio.lambda-request-event-source-of-a-queue studio.lambda-request-event-source-of-a-stream studio.lambda-request-event-source-update-and-delete studio.lambda-request-function-layers studio.lambda-request-function-url studio.lambda-request-invoke studio.lambda-request-invoke-function-error studio.lambda-request-list-functions-pages studio.lambda-request-list-functions-with-a-filter studio.lambda-request-list-layer-versions-pages studio.lambda-request-list-layers-pages studio.lambda-request-list-roles studio.lambda-request-monitor-group-not-held studio.lambda-request-monitor-log-pages studio.lambda-request-monitor-reads studio.lambda-request-publish-layer studio.lambda-request-publish-version studio.lambda-request-read-function studio.lambda-request-read-function-not-held studio.lambda-request-update-function-code studio.lambda-request-update-function-configuration studio.request-needs-the-studio-origin studio.request-reads-no-shared-aws-file
Issue-Commit: 353c7d6aaea6d2ae22034a5190b1f74a82c8fa59

# Check Studio's requests against the emulator without a browser, and keep browser checks for core scenarios only

> Identified against commit `353c7d6aaea6d2ae22034a5190b1f74a82c8fa59`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The owner's decision of 2026-11-30, after issue 721. Checks against a real emulator are needed, but most of them
need no browser, and the integration step is 85% of a whole check's time (33 of 40 minutes; 572 browser checks,
98 engine checks, against about 10,000 Studio unit tests in 5 minutes).

What issue 721 showed: emulator 1.0.828 broke 16 checks. Eight failed on one real fault of Studio (the Lambda list's
`Marker`, which the newer emulator refuses): the engine relayed the request as sent, so no engine check could see
it, and the unit tests answer from fakes, so they passed. Only a check that sends Studio's own request to a real
emulator found it. The other eight asserted the emulator's own limits, error codes and log format word for word,
and found no fault of Studio.

This issue builds the layer the owner asked for: a check that sends, without a browser, the requests Studio's screens
send (through the engine, to a real emulator) and reads the answers as the screens read them. The pm's
recommendation, to be judged in the design: call Studio's own request code (each service's `api.ts` and the like)
rather than a request written out again in the check, so a check cannot pass on a request the screen does not send.
Whether that code runs outside a browser is the first thing to find out; if it cannot, the requests are written in
the engine's integration tests and a unit test of Studio holds each to what the screen sends.

It also changes the working rules, which the owner put in this issue's scope: today every confirmed scenario becomes
an integration check (`.agents/skills/pm/references/lead.md`, `tests/integration/AGENTS.md` and its references,
`studio/references/` where they say the same). After this issue they say: a browser check is written only for a
core scenario; whether a request holds against the emulator is checked in the browserless layer; everything else is
a unit test.

Core scenarios (owner, 2026-11-30, as the pm proposed): per service, that listing, creating, changing and deleting
are reflected in the emulator, and the safety checks (nothing reaches real AWS, no key reaches the browser).
Refusals, empty states, edge values and keyboard handling are unit tests' work.

Also the owner's, 2026-11-30: no check asserts the emulator's own limits, messages or formats word for word; where
an expected value is the emulator's, the check reads it from the emulator. No test takes elapsed time as its
passing condition.

## Evidence

`.pm/run/emulator-1.0.828-failures.md` (the 16 checks and their causes); `.pm/run/check-durations.jsonl` (step
times: studio-unit median 317 s, integration median 1986 s); issue 721; the push runs
https://github.com/IjjS/emuforge/actions/runs/46320944079 and https://github.com/IjjS/emuforge/actions/runs/46343374354.

## Steps to Reproduce

1. Read the manifest rows of one service (Lambda has 54) beside its unit tests and sort them: core scenario, request
   against the emulator, or already a unit test.
2. Time `pm-check <worktree> --checks <the service's ids>`.

## Expected

- The browserless layer exists, with its runner, its place in `pm-check` and in the workflows on GitHub Actions, and
  its rules in the module guides.
- One service is moved as the pattern (Lambda recommended, after issue 721): its core scenarios stay browser checks,
  its request checks are in the new layer, the rest are shown to be unit tests or become one, and the browser checks
  left out are removed with the reason recorded.
- The working rules say which scenario becomes which kind of test.
- The layer would have caught the Lambda `Marker` fault: shown against emulator 1.0.828.

## Out of scope

The other services' browser checks (issue 731). Issue 696 (waits bound to time, lint cases among the tests) and
issue 721 (the checks emulator 1.0.828 broke).
