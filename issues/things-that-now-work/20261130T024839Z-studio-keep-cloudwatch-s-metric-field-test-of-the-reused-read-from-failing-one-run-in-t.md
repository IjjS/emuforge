Issue-Id: 729
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|cloudwatch.metric-field|flaky-reuse-read-test
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/cloudwatch/components/metric-field.test.tsx
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Keep CloudWatch's metric-field test of the reused read from failing one run in three

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The Studio unit test `reuses the read while focused and starts another after returning focus` of
`studio/src/providers/aws/area/services/cloudwatch/components/metric-field.test.tsx` fails about one run in three on
an idle machine: `listNamespaces` is called twice where the test expects once (`:179`). A whole check's
`studio-unit` step then fails on a branch that does not touch CloudWatch. Whether the component reads twice (a fault
of the reuse) or the test opens the dropdown in a way that can start a second read (a fault of the test) is not known.

## Evidence

- Whole check of `feat/86` at `6b124a26` (`emuforge-86/output/checks/2026-11-30T114738.json`, log
  `emuforge-86/output/logs/check-studio-unit.log`): `AssertionError: expected "vi.fn()" to be called 1 times, but got
  2 times` at `metric-field.test.tsx:179:26`; 1 failed, 10032 passed.
- The file run alone three times in that worktree at a load average of 1.85: passed, failed (the same test), passed.
- `git diff main...feat/86` touches no file in `metric-field.tsx`'s imports (`choice-select`, `emulator-line`,
  `failure-states`, `use-token-listing`, `alarm-form`, `metric-api`) nor the test; the test file last changed on
  `main` on 2026-11-27.

## Steps to Reproduce

1. In `studio/`, run `bunx vitest run src/providers/aws/area/services/cloudwatch/components/metric-field.test.tsx`
   several times.
2. About one run in three fails at `:179` with two calls of `listNamespaces`.

## Expected

The test passes on every run; if the component can start a second read of the namespaces while focused, that is
fixed in the component, and the test says the reuse as written.

## Out of scope

The other tests of the file, which passed in every run.
