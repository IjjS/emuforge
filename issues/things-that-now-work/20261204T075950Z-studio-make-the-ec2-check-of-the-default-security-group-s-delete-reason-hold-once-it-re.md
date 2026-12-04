Issue-Id: 755
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|ec2-security-groups-made-elsewhere-and-in-use|default-group-delete-reason-intermittent
Issue-Check-Ids: studio.ec2-security-groups-made-elsewhere-and-in-use
Issue-Commit: c2a7ea964ee11eb916d476fb8243d4a0092c6d53

# Make the EC2 check of the default security group's Delete reason hold: once it read "Select one security group." after selecting the group

> Identified against commit `c2a7ea964ee11eb916d476fb8243d4a0092c6d53`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The pm's whole check of `main` at `c2a7ea96` on emulator 1.0.1046 failed on three checks. Two have their issues
(`engine.relay-s3-put-object-streams-body`, issue 753; `studio.kms-rotate-key`, issue 752). The third is this one:
`studio.ec2-security-groups-made-elsewhere-and-in-use` failed one of its six criteria lines, S4: after "Find by
name" `default` and selecting the group `default`, the reason on the unavailable "Delete" was expected to be
"The default security group cannot be deleted." and read "Select one security group." for the whole 10 s of the
poll, which is what the button says when no row is selected.

The same check passed the same day on the same emulator version in the run on GitHub Actions of `c3aecca3`
(4.9 s there, 14.1 s here), and on 1.0.1036 in the whole checks before it. So it does not fail every time. The
machine was under load when it failed (three unit suites and a queue of checks beside it). What is not known:
whether the selection was not taken by the screen (a fault of the screen, or of how the check selects the row
after the filter), or whether the table drew again after the selection and dropped it. No second run was made
(issue 569).

## Evidence

- Record `.pm/run/main-check-20261204-1046-last.json` (commit `c2a7ea964`, scope `main`, integration failed);
  log `.pm/run/main-check-20261204-1046-integration.log` lines 430 and 916.
- Playwright's context, kept at `.pm/run/main-check-20261204-1046-ec2/error-context.md`: `Expected: "The default
  security group cannot be deleted."`, `Received: "Select one security group."`, 24 polls with that value;
  `studio/ec2-security-groups.spec.ts:91`.
- Passed on 1.0.1046: `.pm/run/ci-c3aecca33.log` lines 540 and 1025 (run 47280878761).

## Steps to Reproduce

1. Run `studio.ec2-security-groups-made-elsewhere-and-in-use` while the machine runs other checks. It failed once
   in the three runs of that day that the pm has logs of.

## Expected

- The requirement finds which side lost the selection, from the screen's code and the check's steps, without
  resting on a rerun.
- If the screen can drop a selection the user made (say, when the list is read again), that is fixed in the screen.
- If the check acts before the screen is settled, the check waits on what the screen shows, not on time.
