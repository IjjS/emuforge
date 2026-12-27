Issue-Id: 894
Issue-Severity: HIGH
Issue-Module: studio
Issue-Kind: bug
Issue-Source: finder
Issue-Key: studio|ec2.rule-prefix-list-choices-next-page|bug
Issue-Check-Ids: studio.ec2-request-rule-prefix-next
Issue-Commit: df4c8b9f35d7bcb4e6e3b658dc5133130e76477f

# Make the second page of EC2 prefix list choices agree with the emulator on 1.0.1407

> Identified against commit `df4c8b9f35d7bcb4e6e3b658dc5133130e76477f`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The whole check on `main` at `df4c8b9f` passed on aws-emulator 1.0.1399 (issue 868's record) and fails on
1.0.1407 in one check, `studio.ec2-request-rule-prefix-next`, added by issue 868 on 2026-12-27. The check seeds
one more managed prefix list than a page holds and compares the page Studio's
`listManagedPrefixListChoices` returns for the next token with a direct `DescribeManagedPrefixLists`.
On 1.0.1407 the two differ: the received page begins two lists later than the expected one and ends with the
51st seeded list and an AWS-owned list, `com.amazonaws.us-east-1.route53-healthchecks` (owner `AWS`), which
1.0.1399 did not return. Whether Studio's paging or the check's direct comparison is at fault is not known.
Every push that touches EC2 or a shared path now fails this check on GitHub Actions.

## Evidence

- `.pm/run/evidence/main-1.0.1407-check-integration-20261228.log` (the whole check's integration log; lines 461
  and 2300 name the check; every other check passed: 1245 request, 373 browser selected).
- `.pm/run/evidence/main-1.0.1407-studio.ec2-request-rule-prefix-next.log` (the check's own log).
- The verdict's difference: expected begins with `…-prefix-next-0`, `-1`, `-2`; received begins with
  `…-prefix-next-2` and ends with `…-prefix-next-49`, `…-prefix-next-50` and
  `pl-00151341a192ac652 com.amazonaws.us-east-1.route53-healthchecks` owner `AWS`.
- The check: `tests/integration/studio/ec2-rule-choices.requests.spec.ts:90-117,165-168`; Studio's read:
  `studio/src/providers/aws/area/services/ec2/rule-choices-api.ts` and
  `studio/src/providers/aws/area/lib/ec2-network-choices.ts` (`CHOICES_PAGE_SIZE`).
- The sibling `studio.ec2-request-rule-prefix-first` passed in the same run.

## Steps to Reproduce

1. Refresh the machine's emulator image to 1.0.1407 (`.pm/bin/pm-emulator-image status`).
2. Run `.pm/bin/pm-check <worktree> --checks studio.ec2-request-rule-prefix-next` on `main`'s head.
3. The check fails with the difference above.

## Expected

On the current emulator the page Studio returns for a prefix list token equals what the emulator returns for the
same token, AWS-owned lists included, and the check states that without depending on which lists the emulator
ships or on their order beyond what the emulator answers. If Studio's paging is at fault, the choice field offers
every list exactly once across its pages.

## Out of scope

Other EC2 choice fields that passed, and the tier `full`.
