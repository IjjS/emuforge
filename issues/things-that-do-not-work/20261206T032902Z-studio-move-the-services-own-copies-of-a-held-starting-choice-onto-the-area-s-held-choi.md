Issue-Id: 795
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|area.held-choice|move-service-copies
Issue-Check-Ids:
Issue-Commit: cde037850efdf23cbb2701344ea0d6432a88421d

# Move the services' own copies of a held starting choice onto the area's held-choice.ts

> Identified against commit `cde037850efdf23cbb2701344ea0d6432a88421d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Issue 670 added the area's held starting choice, `useHeldChoice` in `studio/src/providers/aws/area/components/held-choice.ts`: a choice field that reads its options a page at a time keeps an edited resource's starting value visible and marks it `NOT_IN_LIST` when the list lacks it. `studio/references/aws-area.md` point 9 asks a part a second service needs to live once in `area/components/`, yet five services keep their own copy of the same behavior, each a little different, so a fix to one does not reach the others.

## Evidence
At commit `cde03785` (feat/670), under `studio/src/providers/aws/area/`:

- `services/states/components/listed-choice.ts`
- `services/sns/components/started-choice.ts`
- `services/secretsmanager/components/lifecycle/started-choice.ts`
- `services/lambda/components/role-choice.tsx`
- inline `NOT_IN_LIST` marking of a starting value: `services/s3/pages/notification-page.tsx:371`, `services/ssm/components/form/parameter-fields.tsx:83`, `services/rds/components/create-fields.tsx:263` and `:314`, `services/rds/components/choice-fields.tsx:101`; `services/rds/modify-draft.ts:4` declares its own `NOT_IN_LIST` beside the area's in `components/choice-select.tsx`.

Found by the plan-set review of issue 670 (P2, `design.md` section 2.1), filed at close as recorded in its decisions.

## Steps to Reproduce
1. `grep -rn NOT_IN_LIST studio/src/providers/aws/area/services` and open the files listed above.
2. Compare each with `area/components/held-choice.ts`: each keeps the starting value its own way.

## Expected
Each of these fields keeps its starting choice through `useHeldChoice` (or a variant of it in `area/components/` when a field's shape needs one), the services' copies are removed, and `NOT_IN_LIST` is declared once. The screens behave as today: their confirmed checks still pass unchanged.

## Out of scope
Any change to what these screens show or send.
