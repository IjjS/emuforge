Issue-Id: 765
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|s3-request-notification-destinations|put-notification-answers-401-once
Issue-Check-Ids: studio.request-engine-port-not-reused studio.request-session-refusal-names-its-challenge studio.s3-request-notification-rules studio.s3-request-notification-destinations studio.s3-request-reads-of-a-bucket-not-held
Issue-Commit: b549098bedb5b1e9478039ee80cd5c4bd2b7f942

# Find why the S3 request check of notification destinations once got 401 for PutBucketNotificationConfiguration, and make it hold

> Identified against commit `b549098bedb5b1e9478039ee80cd5c4bd2b7f942`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run on GitHub Actions of the push of `main` at `014f52e3` (the merge of issue 741, made behind `main` by six
paths) failed on one check and no other: `studio.s3-request-notification-destinations`, a request check of S3 that
issue 741 did not touch (it changed the checks of EventBridge, Step Functions, CloudWatch, API Gateway and
CloudFormation). The check's first request through the engine, `PUT /<bucket>/` of
`PutBucketNotificationConfiguration`, was answered 401, 0.26 s after the check began, and Studio's request function
reported `RequestError: PutBucketNotificationConfiguration failed: other.`

It does not fail every time. The run of the next push, `2fa30f97` (the same tree plus one issue file moved), passed
on the same emulator 1.0.1046, as did the runs of `add8c16f` and `eead7c7c` before it and the local whole checks of
issues 741 and 74 that day. What is not known: who answered 401 (the engine, before or after it signed, or the
emulator), and why once. No second run was made (issue 569).

## Evidence

- Run https://github.com/IjjS/emuforge/actions/runs/47306226326 (failure, job `check`, step `integration`), saved
  as `.pm/run/ci-014f52e36.log`: line 394 `studio: failed  studio.s3-request-notification-destinations (0.3s)
  RequestError: PutBucketNotificationConfiguration failed: other.`; lines 1322 to 1335, the check's own log:
  `studio request: PUT /efit-…-s3-rq-nd-n/ -> 401`; line 1319 `request checks 206 passed of 207`; line 10
  `emulator 1.0.1046`. The run selected every service.
- Passed on the same emulator: runs 47306251062 (`2fa30f97`), 47301299309 (`eead7c7c`), 47301206737 (`add8c16f`).

## Steps to Reproduce

1. Not reproduced. The check ran once and failed once in the runs of that day that are logged.

## Expected

- The requirement finds who answers 401 to that request and under which condition, from the engine's code, the
  check's steps and a probe, without resting on a rerun; if it cannot be found, it says what was ruled out and what
  the check or the engine must log so that the next failure tells.
- A fault of the engine (say, a request signed or relayed before something it needs is ready) is fixed in the
  engine; a fault of the check's own steps is fixed in the check, waiting on state and not on time.
