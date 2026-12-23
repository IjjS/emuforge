Issue-Id: 842
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.data-sources|screens
Issue-Check-Ids:
Issue-Commit: 89193e471926f1d6bfb2d58697e6bdf4535bf45c

# Manage AppSync data sources and inspect introspection results

> Identified against commit `89193e471926f1d6bfb2d58697e6bdf4535bf45c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports data sources, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 08-datasources-functions-resolvers.log:26–51 and 15-introspection-and-deletes.log:6–26.
A NONE source appeared in ListDataSources. Introspection of a missing RDS cluster ended in FAILED.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio. Use local CreateApi with name Events and API_KEY as the provider and connection, default publish and default subscribe modes.
3. Use CreateDataSource with name Local and type NONE on each API ID. Open Data sources in Studio and look for each Local source.

## Expected
List, inspect, create, edit and delete sources by parent for both API families. Show service refusals for sources in use. Start introspection and display the status and result or failure returned by GetDataSourceIntrospection.

## Out of scope
Provisioning backing services or assuming successful introspection.
