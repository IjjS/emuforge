Issue-Id: 912
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|aws-landing|leads-to-the-parts-failed-once-on-actions
Issue-Check-Ids: studio.aws-landing-leads-to-the-parts-of-a-service
Issue-Commit: 7d8733f400a915a671b8bd394cca8ea59a183c92

# Find why the SQS landing check failed one criteria line in the push run of ca4199e6

> Identified against commit `7d8733f400a915a671b8bd394cca8ea59a183c92`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The run of the workflow `main` for the push of `ca4199e6` (the merge of issue 891) failed. One browser check
failed in its step `integration`: `studio.aws-landing-leads-to-the-parts-of-a-service`
(`tests/integration/studio/aws-landing.spec.ts`), with `1 of 5 criteria lines failed`. The step's log does not say
which of the five lines failed or why, and the run kept no artifact. The three other checks of the same file
passed in the same run.

The same check passed in the whole check of `feat/891` at `b1782cc7` and of `feat/637` at `ac1e7ace` on this
machine, both with every service selected, and in the push run of `04941547`. The change the push carried is the
shared AWS choice selector; the check opens Home, the SQS landing page and the queue list and does not open a
choice selector. Whether the change, the load of the run or the check itself is the cause is not known.

The same step also ended at its bound: `The action 'integration' has timed out after 75 minutes`, after 1,998
passed checks. That is the fault open issue 849 names (the integration step against its bound of 75 minutes) and
is not this issue's to fix; it is recorded here because this run is its first time-out.

## Evidence

- Run: https://github.com/IjjS/emuforge/actions/runs/53132343497 (conclusion `failure`; `studio-unit` passed,
  `integration` failed, 12:33:54Z to 13:49:06Z on 2027-01-01).
- Services the run selected, as its step `services` printed: `every service:
  studio/src/providers/aws/area/components/choice-placement.css is shared by the services (5 paths)`.
- The failed step's log, the pm's copy, not tracked:
  `.pm/run/evidence/ci-ca4199e64-run-53132343497-integration.log`.

```
studio: failed  studio.aws-landing-leads-to-the-parts-of-a-service (8.6s)  Error: 1 of 5 criteria lines failed:
##[error]The action 'integration' has timed out after 75 minutes.
```

## Steps to Reproduce

Not reproduced at will. Seen once, on GitHub Actions, in the push run of `ca4199e6` with every service selected.

## Expected

The cause is found from the check's own report (which line failed and what it saw), and the check or the product
is corrected so that the check passes in every run with every service selected, by what the page shows and not by
time or a second try. When the step's log cannot name the failing line, that lack is reported as a harness issue.

## Out of scope

The bound of the step `integration` (issue 849). The other landing checks, unless the same cause is found in them.
