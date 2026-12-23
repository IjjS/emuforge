Issue-Id: 840
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.api-keys|screens
Issue-Check-Ids:
Issue-Commit: 00220192b97dd60450d2ac841d828e6b11ae0d93

# Manage AppSync API keys for GraphQL and Events APIs

> Identified against commit `00220192b97dd60450d2ac841d828e6b11ae0d93`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports API keys, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 06-tags-env-apikeys.log:117–137 and 13-channel-namespaces.log:146–171.
CreateApiKey returned 200. ListApiKeys paged two keys using a key ID as the token. Events IDs also worked.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio. Use local CreateApi with name Events and API_KEY as the provider and connection, default publish and default subscribe modes.
3. Call CreateApiKey twice per ID on the emulator, then open API keys for each parent.

## Expected
List all keys by parent, inspect metadata, create, update and delete keys. ListApiKeys reflects the changes. Keep key IDs and pagination tokens out of logs.

## Out of scope
Using keys to execute requests.
