Issue-Id: 900
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|athena.capacity-reservations|screens
Issue-Check-Ids:
Issue-Commit: d724938d91803fa3ffbb2902fc32dc2f3c8c61d2

# Manage Athena capacity reservations and work group assignments

> Identified against commit `d724938d91803fa3ffbb2902fc32dc2f3c8c61d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Athena follow-up 2 of 3 from #105, in order after #899. Studio lacks screens for capacity management supported by the local emulator.

## Evidence

The #105 probes against aws-emulator 1.0.1407 showed the following. CreateCapacityReservation with 24 DPUs returned success. GetCapacityReservation showed PENDING then ACTIVE. PutCapacityAssignmentConfiguration replaced the work group assignments. Delete was refused while active and succeeded after cancellation. The identified revision has no Athena service folder under studio/src/providers/aws/area/services/. The first screens in #105 leave this group unbuilt.

## Steps to Reproduce

1. Create an Athena capacity reservation with a unique name and 24 DPUs in the local emulator and open Athena in Studio.
2. Try to inspect and manage this resource in Studio.

## Expected

List and inspect reservations, create, resize, tag, replace work group assignments, cancel and delete. Show actual allocation, intermediate states and refusals, and confirm destructive actions. Show resources made outside Studio and verify changes with direct local emulator reads.

## Out of scope

Other Athena resource groups and changes to other services.
