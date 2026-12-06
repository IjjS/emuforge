Issue-Id: 791
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|tests.cloudscape-private-status-class|fragile
Issue-Check-Ids:
Issue-Commit: d7e5ef312f7c72e559b94fbaffb4139ec1c3482a

# Assert a status indicator's type without Cloudscape's generated class names

> Identified against commit `d7e5ef312f7c72e559b94fbaffb4139ec1c3482a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Several Studio unit tests hold a status indicator's type (success, in-progress, error) by matching Cloudscape's
generated CSS class name, `awsui_status-<type>_…`. That name is internal to Cloudscape's build and may change with any
Cloudscape upgrade, which would fail these tests although nothing the user sees changed.
`studio/references/test-criteria.md` asks that what is inside a Cloudscape component be found with Cloudscape's test
utils. The implementation review of issue 766 found it in `consumer-status.test.tsx` (P2, `.pm/issue-766/review-impl-r1.md`);
the same pattern was already in five tests of other services.

## Evidence

Files that match `awsui_status-` (at the commit above):

- `studio/src/providers/aws/area/services/kinesis/components/consumer-status.test.tsx` (line 16)
- `studio/src/providers/aws/area/services/s3/pages/bucket-list-page.test.tsx` (line 924)
- `studio/src/providers/aws/area/services/iam/pages/role-list-page.test.tsx`
- `studio/src/providers/aws/area/services/iam/pages/role-page.test.tsx`
- `studio/src/providers/aws/area/services/lambda/pages/function-page.test.tsx`
- `studio/src/providers/aws/area/services/lambda/pages/function-list-page.test.tsx`

## Steps to Reproduce

`grep -rn 'awsui_status-' studio/src`.

## Expected

Each test holds the indicator's type through Cloudscape's test utils (the `StatusIndicatorWrapper` and its own
selectors) or through what the screen exposes, and no test matches an `awsui_` generated class name for it. What each
test asserts stays the same.

## Out of scope

Other `awsui_` class matches (for example `awsui_box`, `awsui_code` in `emulator-line.test.tsx`, `area-layout.test.tsx`,
`empty-bucket-page.test.tsx`) unless the same fix covers them at no cost; the status components themselves.
