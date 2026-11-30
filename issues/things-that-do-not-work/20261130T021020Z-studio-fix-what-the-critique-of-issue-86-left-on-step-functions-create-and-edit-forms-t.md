Issue-Id: 723
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|states.forms|critique-86-p3
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Fix what the critique of issue 86 left on Step Functions' create and edit forms: the role line, the in-flight state, repeated labels

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

What the critique of issue 86 found on Create state machine (S2) and Edit state machine (S4) and did not hold the
issue up for (P3 only). The forms work; these are rough edges:

- "Definition" and "Encryption" are both a container header and a field label.
- Role and Encryption do not look disabled while a create or a save is in flight, though they take no input.
- The name rule is a run of 22 glyphs that is hard to read, with no final period.
- S4 does not show the machine's type, which "Check definition" uses.
- At 390 S4's role trigger cuts the role ARN with an ellipsis; the role S4 opens with lacks its "Trusts Step
  Functions" tag until the list is opened.
- The line under the role field when no role trusts Step Functions repeats the field description's state list, sits
  outside the select's `aria-describedby`, uses `text-status-inactive` (reads as disabled), goes stale when the user
  comes back from making a role elsewhere (no read on focus or visibility), and says what will not run but not what
  to do.
- `trustsService` ignores `NotAction` and a wildcard principal, so that line can be wrong for an unusual trust policy.

## Evidence

The impeccable critique of issue 86 on the built app of `feat/86`, rounds 1 to 11 (`.pm/issue-86/review-final-r1.md` to `review-final-r11.md`, kept under `.pm/archive/86/`; snapshots under `studio/.impeccable/critique/` in the worktree). Each line below is a P3 the issue did not hold up for, still listed as unchanged in the last round that scored the screen. Paths are under `studio/src/providers/aws/area/services/states/`.

- Round 1: `pages/create-state-machine-page.tsx:286, :298`; `pages/edit-state-machine-page.tsx:254-269`;
  `name-rule.ts:35`; `components/role-field.tsx` (390 trigger); S4's type.
- Round 2: `pages/edit-state-machine-page.tsx:82` (the opening role's tag).
- Round 3: `components/role-field.tsx:22-30, :111-118` (the line's wording, its place outside `aria-describedby`, its colour).
- Round 4: `components/role-field.tsx:59-80, 111-118` (stale on return; crit B measured 0 `ListRoles` on focus).
- Round 5: `components/role-field.tsx:24-25, 105-109` (no next step); `area/components/role-choices.ts:114-120`
  (`trustsService`).

## Steps to Reproduce

1. Start a fresh emulator with no IAM role; open Create state machine at 390x844.
2. Read the role field: the line under it repeats the description and is grey.
3. Make a role trusted by `states.amazonaws.com` in another tab and come back: the line still says none trusts.
4. Create a machine with that role, open Edit: the type is not shown and the role trigger is cut.

## Expected

- One name for each section; inert fields look disabled in flight; the name rule reads in groups and ends with a period.
- S4 shows the type and the opening role with its tag; the role is readable at 390.
- The no-trust line is short, in the field's description, in body colour, read again on return, and says the next
  step; it is right for a policy with `NotAction` or a wildcard principal.

## Out of scope

The document field's font (#727). A link into IAM's screens (requirement of issue 86, section 5).
