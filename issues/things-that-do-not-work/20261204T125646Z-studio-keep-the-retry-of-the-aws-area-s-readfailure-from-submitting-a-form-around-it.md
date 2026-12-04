Issue-Id: 785
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.read-failure-retry|submits-a-form
Issue-Check-Ids:
Issue-Commit: 71ff08488e1630722fe2dd46b3718ccf28b30c2b

# Keep the Retry of the AWS area's ReadFailure from submitting a form around it

> Identified against commit `71ff08488e1630722fe2dd46b3718ccf28b30c2b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The "Retry" button of the AWS area's shared `ReadFailure` (`studio/src/providers/aws/area/components/failure-states.tsx:179`) is a Cloudscape `Button` with no `formAction`, so inside a `<form>` it is a submit button: choosing "Retry" for a failed read submits the form around it. No "Retry" is meant to submit a form.

ECS's "Update service" dialog shows a `ReadFailure` inside its form since issue 680. To keep "Retry" from submitting it, `studio/src/providers/aws/area/services/ecs/components/service-network-fields.tsx` (lines 84-91, `failureRef`) reaches into the DOM `ReadFailure` renders and sets the button's `type` to `button` by hand. That holds only while the same `<button>` element stays under the wrapper; a button rendered anew is a submit button again. The area's own way is the prop: `formAction="none"` (`ecs/pages/run-task-page.tsx:310`). The shared file was no unit's of issue 680, so the finding was filed and not fixed there.

## Evidence
- `.pm/archive/680.md` names the implementation review's third round (`review-impl-r3.md`, pass, P2 1) on `feat/680` at 653e7759, which found it.
- `failure-states.tsx` line 179 on this commit: `<Button onClick={onRetry}>Retry</Button>`.
- `service-network-fields.tsx` lines 84-91 on this commit: `const retry = element?.querySelector('button'); ... retry.type = 'button';` under the comment "ReadFailure uses Cloudscape's default submit button."

## Steps to Reproduce
1. In a unit test, render `ReadFailure` inside a `<form>` with an `onSubmit` spy.
2. Choose "Retry".
3. The form's `onSubmit` is called.

## Expected
- "Retry" of `ReadFailure` inside a form calls its `onRetry` and does not submit the form, in a unit case of `failure-states`.
- `service-network-fields.tsx` no longer rewrites the button through the DOM, and its form-wrapped case of `service-network-fields.test.tsx` still passes.
- Every other screen that shows `ReadFailure` behaves as before.

## Out of scope
The words and layout of the failure states. Focus after a successful retry, which issue 680 settled for its forms.
