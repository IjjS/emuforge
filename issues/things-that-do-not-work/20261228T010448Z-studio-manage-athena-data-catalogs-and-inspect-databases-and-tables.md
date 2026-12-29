Issue-Id: 899
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|athena.data-catalogs|screens
Issue-Check-Ids:
Issue-Commit: d724938d91803fa3ffbb2902fc32dc2f3c8c61d2

# Manage Athena data catalogs and inspect databases and tables

> Identified against commit `d724938d91803fa3ffbb2902fc32dc2f3c8c61d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Athena follow-up 1 of 3 from #105, in order after #105. Studio lacks screens for catalog management and metadata browsing supported by the local emulator.

## Evidence

The #105 probes against aws-emulator 1.0.1407 showed the following. ListDataCatalogs returned AwsDataCatalog. GetDataCatalog refused that built-in name, but ListDatabases succeeded. CreateDataCatalog and GetDataCatalog succeeded for a new GLUE catalog. ListTableMetadata returned a Glue table. The identified revision has no Athena service folder under studio/src/providers/aws/area/services/. The first screens in #105 leave this group unbuilt.

## Steps to Reproduce

1. Open the local Athena service with its built-in AwsDataCatalog and default database.
2. Try to inspect and manage this resource in Studio.

## Expected

List and inspect catalogs, including databases and table metadata when available even if the catalog description fails. Create, edit, tag and delete user catalogs where supported. Distinguish the built-in catalog and preserve service refusals. Show resources made outside Studio and verify changes with direct local emulator reads.

## Out of scope

Other Athena resource groups and changes to other services.
