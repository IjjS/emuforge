Issue-Id: 727
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|area.document-field|code-font
Issue-Check-Ids:
Issue-Commit: 6b124a26332e9fe28eec19c5f6d2ed86c9bea66d

# Edit documents in a code font without soft wrap in the area's document field

> Identified against commit `6b124a26332e9fe28eec19c5f6d2ed86c9bea66d`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The area's document field, which edits JSON documents (Step Functions' definitions, and the documents of SSM, Secrets
Manager, KMS and ECS), uses a proportional font with soft wrap. At 390 a stored minified definition breaks mid-token,
and an indented one loses its columns.

## Evidence

The impeccable critique of issue 86, round 2 (`.pm/issue-86/review-final-r2.md`, kept under `.pm/archive/86/`):
`studio/src/providers/aws/area/components/document-field.tsx:39-49`, seen on S2 and S4 of Step Functions. The crit
rated it P3 in issue 86 because the component is shared and issue 86 did not change it, and recommended its own issue.
Still listed in rounds 3 to 5.

## Steps to Reproduce

1. Start a fresh emulator and Studio; create a Step Functions state machine.
2. Open its Edit page at 390x844: the definition is in a proportional font and the minified JSON breaks inside tokens.

## Expected

The document field edits in the area's code font with no soft wrap (a sideways scroll in the field), on every service
that uses it.

## Out of scope

The read-only definition view of a state machine's page (#724).
