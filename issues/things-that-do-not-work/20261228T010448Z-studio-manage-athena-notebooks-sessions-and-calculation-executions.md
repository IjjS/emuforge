Issue-Id: 901
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|athena.spark|screens
Issue-Check-Ids:
Issue-Commit: d724938d91803fa3ffbb2902fc32dc2f3c8c61d2

# Manage Athena notebooks, sessions and calculation executions

> Identified against commit `d724938d91803fa3ffbb2902fc32dc2f3c8c61d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Athena follow-up 3 of 3 from #105, in order after #900. Studio lacks screens for Spark notebooks and interactive compute supported by the local emulator.

## Evidence

The #105 probes against aws-emulator 1.0.1407 showed the following. CreateNotebook and ListNotebookMetadata succeeded in a Spark group. StartSession and ListSessions succeeded. StartCalculationExecution with print(1) in a PySpark 3 session returned an ID and GetCalculationExecutionStatus reported COMPLETED. The identified revision has no Athena service folder under studio/src/providers/aws/area/services/. The first screens in #105 leave this group unbuilt.

## Steps to Reproduce

1. Create a PySpark engine version 3 work group and a notebook with CreateNotebook in the local emulator. Open Athena in Studio.
2. Try to inspect and manage this resource in Studio.

## Expected

List, create, inspect, edit, import, export and delete notebooks. List and inspect sessions and executors, start and terminate sessions, and start, inspect and stop calculations. Account for engine-specific availability and credential-bearing responses under the Studio safety rules. Show resources made outside Studio and verify changes with direct local emulator reads.

## Out of scope

Other Athena resource groups and changes to other services.
