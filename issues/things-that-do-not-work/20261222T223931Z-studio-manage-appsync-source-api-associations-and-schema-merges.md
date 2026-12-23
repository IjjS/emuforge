Issue-Id: 845
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.source-associations|screens
Issue-Check-Ids:
Issue-Commit: f9d2ec52c4c6b40e04bb3bfd127f7550c2690f5e

# Manage AppSync source API associations and schema merges

> Identified against commit `f9d2ec52c4c6b40e04bb3bfd127f7550c2690f5e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports source API associations, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 11-source-api-associations.log:26–31,101–116,136–151.
Both association directions worked. StartSchemaMerge progressed to MERGE_SUCCESS. A DELETION_SCHEDULED association remained readable.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio. Create a merged API named Combined with an execution role ARN.
3. Call AssociateSourceGraphqlApi with Combined as merged API and Demo as source on the emulator. Look for the link under Source API associations.

## Expected
Associate and disassociate from either side, list, inspect and update associations, start merges and list types by association. Display actual merge and deletion states including scheduled operations.

## Out of scope
Assuming scheduled deletion completed or editing source schemas.
