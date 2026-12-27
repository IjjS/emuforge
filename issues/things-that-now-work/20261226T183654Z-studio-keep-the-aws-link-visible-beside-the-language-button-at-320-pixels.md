Issue-Id: 884
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|aws.top-navigation|language-overlaps-aws
Issue-Check-Ids: studio-unit:src/app/frame.test.tsx
Issue-Commit: c14d046f6240b7b677e8f844965d056d7b27121c

# Keep the AWS link visible beside the language button at 320 pixels

> Identified against commit `c14d046f6240b7b677e8f844965d056d7b27121c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

At 320 CSS pixels the language button covers part of the AWS link in Studio's top navigation. Compare the same header on the wider IAM Create policy screen.

## Evidence

The built Studio critique at 08f1f4ab recorded the 320px scratchpad observation in `.pm/issue-852/review-final-r1.md:27` ("the "AWS" link is clipped behind the language button"). Round 3 carried it forward without a new measurement.

## Steps to Reproduce

1. Open Studio against a fresh local emulator in English at /aws/iam/policies/create.
2. Narrow the viewport from 390 to 320 CSS pixels and inspect the top navigation.

## Expected

The AWS label is legible in full at 320px. The link and language control are separately operable.

## Out of scope

IAM editor behavior and changes to the available languages.
