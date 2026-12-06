Issue-Id: 793
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws-area.read-failure-retry|no-feedback-on-repeated-refusal
Issue-Check-Ids:
Issue-Commit: f2288768e598af2d4405898b586c4a9dea288368

# Give feedback when the AWS area's ReadFailure Retry meets the same refusal again

> Identified against commit `f2288768e598af2d4405898b586c4a9dea288368`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The "Retry" of the AWS area's shared `ReadFailure` (`studio/src/providers/aws/area/components/failure-states.tsx:179`)
sends the read again, but while the request runs it shows no pending state, and when the emulator refuses it again
with the same answer, the button, the failure text and the area's live announcement stay exactly as they were. A user
who chooses "Retry" cannot tell whether anything happened. When a retry succeeds, the recovered data replaces the
failure and focus falls back to the document body, since the "Retry" button that held it is gone.

`ReadFailure` is the same in every section of every AWS area screen, so the fix is the area's, not one screen's. Issue
758's critique found it on ECR's image page (manifest section) and left it as a P3 because the file is no unit's of 758.

## Evidence
- `.pm/archive/758.md` names the critique's final round 3 (`review-final.md`, P3 1) on `feat/758` at 6e948119:
  `manifest-section.tsx:80`, "Retry sends another request, but an identical refusal leaves the button, error and live
  announcement unchanged. A successful retry restores the manifest and returns focus to the document body."
- `failure-states.tsx` lines 160-183 on this commit: `ReadFailure` renders `<Button onClick={onRetry}>Retry</Button>`
  with no `loading` state, and the announcer (line 234) repeats nothing when the text it holds does not change.

## Steps to Reproduce
1. Open a screen whose read is refused (for example an ECR image whose manifest read the emulator refuses).
2. Choose "Retry" while the emulator still refuses the read with the same answer.
3. Nothing visible or announced changes, during the request or after it.

## Expected
- While a retry runs, its "Retry" shows a pending state.
- A retry refused again with the same answer is announced again through the area's live region.
- After a successful retry, focus moves into the recovered section instead of the document body.
- Every screen that shows `ReadFailure` keeps its failure text and layout; unit cases of `failure-states` hold the three
  points.

## Out of scope
"Retry" inside a form submitting it (issue 785). The words of the failure states.
