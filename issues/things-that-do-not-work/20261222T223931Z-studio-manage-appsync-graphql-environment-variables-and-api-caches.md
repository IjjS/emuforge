Issue-Id: 844
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.execution-settings|screens
Issue-Check-Ids:
Issue-Commit: 9ac32c13d5023e0ffecedfbb2b302bd64d1a13a0

# Manage AppSync GraphQL environment variables and API caches

> Identified against commit `9ac32c13d5023e0ffecedfbb2b302bd64d1a13a0`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports environment variables and API caches, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 06-tags-env-apikeys.log:72–107 and 10c-cache-update-delete.log:1–11,66–76.
PutGraphqlApiEnvironmentVariables replaced the map. A cache progressed from CREATING to AVAILABLE and later from DELETING to a missing cache.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio.
3. Set variables {"STAGE":"dev"} with local PutGraphqlApiEnvironmentVariables and open the API settings in Studio.

## Expected
Read, replace and clear variables with results matching GetGraphqlApiEnvironmentVariables. Create, inspect, update, flush and delete the API cache and show the reported lifecycle state.

## Out of scope
Measuring runtime cache performance.
