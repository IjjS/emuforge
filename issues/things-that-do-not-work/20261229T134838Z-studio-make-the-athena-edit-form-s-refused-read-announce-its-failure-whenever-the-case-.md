Issue-Id: 908
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|athena-group-form|edit-read-refusal-announcement-unit-case
Issue-Check-Ids: none (a Studio unit case)
Issue-Commit: 0ddf81b7c2e9ee21633b49228904ac9e91f6d38b

# Make the Athena edit form's refused read announce its failure whenever the case looks for it

> Identified against commit `0ddf81b7c2e9ee21633b49228904ac9e91f6d38b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

One Studio unit case of the Athena work group form failed in the whole check of `main` and passed in the whole
check of its own issue (#105) on the same code: `the read of an edit > shows why it was refused in place of the
form, and recovers` in `studio/src/providers/aws/area/services/athena/group-form/flows.test.tsx`. After the Retry
button appears the case reads the announcement at once (line 988) and found it empty, where it expects
`Could not load work group.`. The three sibling cases of the same table (denied, lost with the emulator, lost with
the engine) passed in the same run. The case took 15 ms; its siblings about 140 ms.

Either the form announces the failure later than it shows it, so the case reads too early, or the form sometimes
does not announce a refused read at all. Which of the two is not known. A step that fails has failed (no second
run), so while this stands any branch's whole check can fail on it.

## Evidence

- Whole check of `main` at `0ddf81b7`, 2026-12-29, step `studio-unit`: 1 failed, 21,784 passed (1,109 files). The
  pm's copy of the end of the step's log, not tracked:
  `.pm/run/evidence/main-0ddf81b7-studio-unit-athena-group-form-announce.log`.

```
FAIL  src/providers/aws/area/services/athena/group-form/flows.test.tsx > the read of an edit > shows why it was refused in place of the form, and recovers
AssertionError: expected '' to be 'Could not load work group.' // Object.is equality
 ❯ src/providers/aws/area/services/athena/group-form/flows.test.tsx:988:25
```

- The same case passed in the whole check of `feat/105` at `ae955ff3` (#105's record) and in the unit step of the
  push run of `0ddf81b7` on GitHub Actions.

## Steps to Reproduce

Not reproduced at will. Seen once, in the full Studio unit suite of `pm-check .` on `main` at `0ddf81b7` while
other checks ran on the machine.

## Expected

The case reads the announcement only when the form has made it, by what the form shows and not by time or a
second try, and passes in every run of the full suite; or, when the form is found not to announce a refused read
in some order of events, the form announces it and the case shows that.

## Out of scope

The other announcements of the Athena screens, unless the same cause is found in them. Raising a case limit, a
retry or a wait on time.
