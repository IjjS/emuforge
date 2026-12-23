Issue-Id: 841
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.schema|screens
Issue-Check-Ids:
Issue-Commit: 734eda3c035b81a9a88e8f9d9bb7040c2e041825

# Upload AppSync GraphQL schemas and manage types

> Identified against commit `734eda3c035b81a9a88e8f9d9bb7040c2e041825`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports schema and type management, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 07-schema-types.log:134–159.
A failed upload reported FAILED and left existing types intact.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio.
3. Call StartSchemaCreation with SDL type Query { hello: String } and inspect GetSchemaCreationStatus. Open the API after SUCCESS and look for Query.

## Expected
Upload a schema, see its reported status and errors, and inspect SDL and JSON from GetIntrospectionSchema. List, create, inspect, edit and delete types with results matching local reads.

## Out of scope
Executing queries and managing field resolvers.
