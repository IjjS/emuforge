Issue-Id: 564
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|ec2.launch-templates|not-built
Issue-Check-Ids: studio.ec2-launch-from-saved-template studio.ec2-request-templates studio.ec2-request-templates-next studio.ec2-request-template-default studio.ec2-request-launch-template studio.ec2-request-delete-template studio.ec2-request-template-images-next studio.ec2-request-template-images-name-next studio.ec2-request-template-types studio.ec2-request-template-types-next studio.ec2-request-template-types-name studio.ec2-request-template-types-name-next studio.ec2-request-template-vpcs studio.ec2-request-template-vpcs-next studio.ec2-request-template-zones studio.ec2-request-template-profiles-next studio.ec2-request-template-groups-name-next studio.ec2-request-create-template-minimal studio.ec2-request-create-template-profile-warning studio.ec2-request-create-template-network studio.ec2-request-create-template-subnet studio.ec2-request-create-template-subnet-false studio.ec2-request-create-template-groups studio.ec2-request-create-template-groups-false studio.ec2-request-create-template-spot studio.ec2-request-create-template-enclave studio.ec2-request-create-template-flags studio.ec2-request-create-template-settings
Issue-Commit: 9bb0a6c407d4ad2dac9aaa256bd8789cb6fa5ee5

# Build EC2's launch template screens: create one, launch from it, delete it

> Identified against commit `9bb0a6c407d4ad2dac9aaa256bd8789cb6fa5ee5`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

A developer cannot manage launch templates in Studio or launch from one.

## Evidence

aws-emulator 1.0.531 (commit 64bde3bf), called directly while issue 553 was planned (its plan's probes 1 to 6): `CreateLaunchTemplate`, `DescribeLaunchTemplates`, `RunInstances` from a template and `DeleteLaunchTemplate` all answer. The requirement of issue 553 lists this task in its task table as supported by the emulator and left out of that issue (PM decision of 2026-11-20: each later task is filed as its own issue).

## Steps to Reproduce

1. Start a fresh emulator and Studio.
2. Open `/aws/ec2`.
3. Look for the task: no screen or action offers it.

## Expected

- A list of templates; create and delete reach the emulator; the launch form can start from a template.

## Out of scope

- Template versions beyond what the emulator answers.
