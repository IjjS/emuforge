Issue-Id: 862
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|cloudfront.distributions|keyboard
Issue-Check-Ids:
Issue-Commit: 4837f128c6da2ee3c439a29e1357cbb4b15640d4

# Keep keyboard focus and announce validation in CloudFront distribution workflows

> Identified against commit `4837f128c6da2ee3c439a29e1357cbb4b15640d4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Keyboard users lose their place after reordering or completing a tag change. Adding trust entries leaves focus behind. Validation summaries can repeat or go unannounced.

## Evidence

Issue #125 built Studio captures under `output/captures/final-seeded-r10` and critique observations in `review-final-r10.md:28`, `r11:32`, `r12:31,33–34` and `r13:29`. Move origin 1 down and tag Save or Remove returned focus to the document body.

## Steps to Reproduce

1. Open CloudFront in local Studio and create a standard distribution with two custom origins and two path behaviors.
2. Use the keyboard to reorder each list in Edit, then add a trusted signer and key group.
3. On detail, save and remove a tag. Inspect focus after each action.
4. With a screen reader, submit an invalid path, add a path and repair the error. Submit Edit with an incomplete viewer mTLS trust store.

## Expected

Focus stays with the moved row even at a boundary, enters newly added trust inputs and returns to a usable tag action after a successful change.
Validation announces each summary once, identifies the affected path by its visible row number and communicates correction. Edit identifies the invalid field and announces the summary.

## Out of scope

Changes to validation rules, API requests or shared Cloudscape controls.
