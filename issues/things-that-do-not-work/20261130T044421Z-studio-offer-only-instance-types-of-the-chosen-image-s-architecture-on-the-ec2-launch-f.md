Issue-Id: 732
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|ec2.launch-form|type-of-another-architecture-than-the-image
Issue-Check-Ids:
Issue-Commit: 3d1cce429033b2dfe2a4926856a793183454ae2a

# Offer only instance types of the chosen image's architecture on the EC2 launch form

> Identified against commit `3d1cce429033b2dfe2a4926856a793183454ae2a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The EC2 launch form (`/aws/ec2/instances/launch`) offers, in "Instance type", every type the chosen zone offers,
whatever the architecture of the chosen image. With an image chosen the field's description reads "The chosen image
is {architecture}." and each type's option shows its architectures, but a type of another architecture can be chosen
and "Launch instance" pressed. Since emulator 1.0.828 the emulator refuses such a pair, so a developer learns it
only after the whole form is filled. The reference is the direct call: `RunInstances` with the same pair is refused
the same way. `studio/references/create-forms.md`, C3, narrows a dependent choice to its parent even where the
emulator accepts more; here the emulator no longer accepts more.

## Evidence

Emulator 1.0.828 (`8efedad2`), called directly on 2026-11-30 (issue 721's probes, `.pm/issue-721/probe/probe-2.log`):

- `RunInstances` with the x86_64 image `ami-00000000000000017` and `a1.2xlarge`: 400 `InvalidParameterValue` "The
  architecture 'arm64' of the specified instance type does not match the architecture 'x86_64' of the specified AMI.
  …"; with the arm64 image `ami-00000000000000027` and `c3.large` or `t3.micro`: the same, the other way round.
- The same images with `c3.large` and `a1.2xlarge` respectively launch.
- The first six types us-east-1f offers are `a1.*` (arm64), and every image the form's default lists first is x86_64
  (`probe-1.log`, section 6).
- `studio.ec2-launch-and-retype-follow-the-vpc-and-the-zone` failed on 1.0.828 with that refusal shown by the form
  (`.pm/run/emulator-1.0.828-failures.md`).
- The form's code: `studio/src/providers/aws/area/services/ec2/launch-form.ts`, `typeDescription`; the types' source
  in `choices-queries.ts` carries each type's `architectures` and is not narrowed by the image.

## Steps to Reproduce

1. Open `/aws/ec2/instances/launch`, choose an x86_64 image (the first offered) and a subnet in us-east-1f.
2. In "Instance type" choose `a1.2xlarge` (its option shows `arm64`).
3. "Launch instance": the emulator's refusal is shown; no instance is made.

## Expected

- With an image chosen whose answer gave an architecture, "Instance type" offers only the types whose architectures
  include it; a type chosen before that the new list lacks is cleared, as a dependent choice is (C3).
- With no image chosen, or one whose answer gave no architecture, the list is as today.
- A check launches from the form with an arm64 image and sees no x86_64-only type offered; the emulator reports the
  instance.

## Out of scope

The instance page's "Change instance type" editor: the emulator accepts a change to a type of another architecture
on a stopped instance (`.pm/issue-721/probe/probe-4.log`).
