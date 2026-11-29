Issue-Id: 714
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito.pool-form|tag-editor
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Move the Cognito user pool form's tag rows to the area's shared tag editor

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The user pool forms of issue 134 draw their tag rows with a part of their own, `services/cognito/components/pool-tags-field.tsx`, over the area's `components/tags.ts` (`validateTags`). The area's `components/tags-field.tsx` on `main` checks no lengths, and the tag editor that issue 86 (Step Functions) lifts into the area was not on `main` when issue 134 was built, at a time the area's shared files were to be left alone. Once that editor is on `main`, the pool form has a second tag editor beside it that does the same thing.

Reference: the area's own rule on shared parts (`studio/references/own-layer.md`): a part two services need is the area's.

## Evidence
- At commit `60cd3a9f`, `studio/src/providers/aws/area/components/` holds `tags.ts` and `tags-field.tsx`; `tags-field.tsx` validates no key or value length.
- The emulator's `UpdateUserPool` accepts 51 tags, a key `aws:x`, a key of 129 characters and an empty key, which `TagResource` refuses (issue 134's `probe-6.log`), so the pool form must check the tag rules itself: a key of 1 to 128 characters not starting `aws:`, a value of up to 256, no key twice, 50 tags.
- `.pm/issue-134/design.md`, section 3, records the choice.

## Steps to Reproduce
1. On `main` with issues 86 and 134 merged, open `studio/src/providers/aws/area/services/cognito/components/pool-tags-field.tsx` and the area's lifted tag editor.
2. Both draw rows of key and value with the same rules.

## Expected
- The user pool create and edit forms draw their tags with the area's shared tag editor, with the same rules and messages as before; `pool-tags-field.tsx` is gone.
- The pool forms' unit and integration checks pass unchanged in what they assert.
- The critique of the two forms passes.

## Out of scope
Any change to the tag rules or to another service's forms. Any engine change.
