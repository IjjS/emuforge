Issue-Id: 817
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ses.receiving|screens
Issue-Check-Ids:
Issue-Commit: 02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171

# Manage SES receipt filters and ordered receipt rules

> Identified against commit `02daccaefd38b3b0bdc6a2c8e1bc6b6bd8a36171`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

SES follow-up G of #266. Studio has email identity screens but lacks this workflow supported by direct local SES calls.

Configure receipt filters, rule sets and ordered rules (DescribeActiveReceiptRuleSet, DescribeReceiptRuleSet, DescribeReceiptRule, CloneReceiptRuleSet, SetActiveReceiptRuleSet, Create/Update/DeleteReceiptRule, SetReceiptRulePosition, ReorderReceiptRuleSet, DeleteReceiptRuleSet and DeleteReceiptFilter, §3b). SendBounce returns 501.

## Evidence

Local aws-emulator 1.0.1347, #266 probe (ses-support.md). The set read returned 200. An absent SNS target returned InvalidSnsTopic and IPv6 filter input returned InvalidParameterValue (v1r:7,17,61).
Studio registers only the identity list, create and detail pages in studio/src/providers/aws/area/services/ses/screens.ts.

## Steps to Reproduce

1. Start a fresh local emulator and Studio in us-east-1.
2. Call CreateReceiptRuleSet with RuleSetName rs1 and DescribeReceiptRuleSet for rs1 directly on that emulator.
3. Open AWS > SES and try to perform the workflow above. Studio has no corresponding controls.

## Expected

List, inspect, create and delete filters and sets. Cloning, activation and rule edits preserve the order and targets returned by the emulator. Show invalid target errors.

Check supported reads and actions against the current emulator, including tags where supported. Confirm destructive changes locally and verify state on refresh.

## Out of scope

Other SES follow-ups, real AWS and implementing missing emulator operations.
