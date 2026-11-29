Issue-Id: 720
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|ec2.instance-list|narrow-layout-and-controls
Issue-Check-Ids:
Issue-Commit: fb1153e752cc1383a76d57c1b9138c40e38f019a

# EC2 instance list: header actions stack at 390, no table preferences, disabled state items give no reason

> Identified against commit `fb1153e752cc1383a76d57c1b9138c40e38f019a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The critique of issue 699 scored the EC2 instance list as a screen reached from the landing page and found faults of
the list itself, none of them issue 699's: at 390 wide the header's actions stack and the (i) control and the header
are cut short, and the description breaks inside the word at "case-"; at 1280 the table scrolls sideways; the table has
no preferences; the instance state items that cannot be chosen are disabled without a reason.

## Evidence

`.pm/issue-699/review-final-r1.md`, `review-final-r2.md`, `review-final-r8.md` and `review-final.md` (r11), the P3
findings on `/aws/ec2/instances`. The one P2 on this screen (the Instance ID wrapping at its hyphen at 1280) was fixed
in issue 699.

## Steps to Reproduce

1. Open `/aws/ec2/instances` at 390 wide, then at 1280.
2. Read the header's actions, the (i) control, the description and the table; open "Instance state" with no row
   selected.

## Expected

The header's actions fit at 390 without stacking over the title, the description breaks between words, the table
offers preferences or fits at 1280, and a disabled state item says why it cannot be chosen.

## Out of scope

The landing page and the side navigation.
