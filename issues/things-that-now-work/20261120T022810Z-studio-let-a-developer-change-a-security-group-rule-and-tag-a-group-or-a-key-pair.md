Issue-Id: 566
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ec2.rule-change-and-tags|not-built
Issue-Check-Ids: studio.ec2-edit-security-group-rule studio.ec2-request-rule-peer-groups studio.ec2-request-rule-prefix-first studio.ec2-request-rule-read-first studio.ec2-request-rule-prefix-next studio.ec2-request-rule-read-next studio.ec2-request-rule-edit-tcp-ports studio.ec2-request-rule-edit-ipv4 studio.ec2-request-rule-edit-ipv6 studio.ec2-request-rule-edit-description studio.ec2-request-rule-edit-clear studio.ec2-request-rule-edit-group studio.ec2-request-rule-edit-self studio.ec2-request-rule-edit-prefix-own-ipv4 studio.ec2-request-rule-edit-prefix-own-ipv6 studio.ec2-request-rule-edit-prefix-aws-ipv4 studio.ec2-request-rule-edit-prefix-aws-ipv6 studio.ec2-request-rule-edit-icmp-zero studio.ec2-request-rule-edit-icmp-code studio.ec2-request-rule-edit-icmp-all studio.ec2-request-rule-edit-all studio.ec2-request-rule-edit-numeric studio.ec2-request-rule-edit-bad-cidr studio.ec2-request-rule-edit-lost-peer studio.ec2-request-rule-edit-lost-rule studio.ec2-request-group-tags-read studio.ec2-request-group-tag-add studio.ec2-request-group-tag-add-empty studio.ec2-request-group-tag-edit studio.ec2-request-group-tag-clear studio.ec2-request-group-tag-reserved studio.ec2-request-group-tag-delete studio.ec2-request-group-tag-absent studio.ec2-request-pair-tags-read studio.ec2-request-pair-tag-add studio.ec2-request-pair-tag-add-empty studio.ec2-request-pair-tag-edit studio.ec2-request-pair-tag-clear studio.ec2-request-pair-tag-reserved studio.ec2-request-pair-tag-delete studio.ec2-request-pair-tag-absent studio.ec2-request-pair-tag-stale-save studio.ec2-request-pair-tag-stale-delete studio.ec2-request-rule-peer-groups-next
Issue-Commit: 9bb0a6c407d4ad2dac9aaa256bd8789cb6fa5ee5

# Let a developer change a security group rule and tag a group or a key pair

> Identified against commit `9bb0a6c407d4ad2dac9aaa256bd8789cb6fa5ee5`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

A rule of a security group (issue 553) can only be added and deleted, and groups and key pairs cannot be tagged in Studio.

## Evidence

aws-emulator 1.0.531 (commit 64bde3bf), called directly while issue 553 was planned (its plan's probes 1 to 6): `ModifySecurityGroupRules` and `UpdateSecurityGroupRuleDescriptionsIngress`/`…Egress` answer; `CreateTags` works on a group and a key pair. The requirement of issue 553 lists this task in its task table as supported by the emulator and left out of that issue (PM decision of 2026-11-20: each later task is filed as its own issue).

## Steps to Reproduce

1. Start a fresh emulator and Studio.
2. Open `/aws/ec2`.
3. Look for the task: no screen or action offers it.

## Expected

- A rule's ports, source and description are changed from the group's page and the emulator reports the change; tags of a group and a key pair are shown and changed.

## Out of scope

- Nothing else.
