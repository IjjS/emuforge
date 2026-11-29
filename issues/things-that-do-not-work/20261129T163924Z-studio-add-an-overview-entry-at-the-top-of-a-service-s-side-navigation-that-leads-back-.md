Issue-Id: 719
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|aws-area.side-navigation|overview-entry
Issue-Check-Ids:
Issue-Commit: fb1153e752cc1383a76d57c1b9138c40e38f019a

# Add an Overview entry at the top of a service's side navigation that leads back to its landing page

> Identified against commit `fb1153e752cc1383a76d57c1b9138c40e38f019a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

On a screen of a service, the way back to the service's landing page is the navigation's header and the service's
crumb. The critique of issue 699 (rounds 1 and 8, P3) found that neither reads as an entry: on the landing page no
entry of the navigation is current, and from a list a developer looks for a first entry that leads back.

## Evidence

`.pm/issue-699/review-final-r1.md` and `review-final-r8.md`, the P3 on the navigation; requirement R5.6 of issue
699 kept the navigation's entries as they were, and R2.5 made the header the current link on the landing page.

## Steps to Reproduce

1. Open `/aws/sqs/queues`.
2. Look in the side navigation for an entry that leads to `/aws/sqs`: only the header does.

## Expected

An entry "Overview" at the top of each service's navigation leads to the landing page and is current on it.

## Out of scope

The entries' order, groups and marks.
