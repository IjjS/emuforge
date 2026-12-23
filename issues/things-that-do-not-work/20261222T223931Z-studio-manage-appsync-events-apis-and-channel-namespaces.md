Issue-Id: 846
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.events|screens
Issue-Check-Ids:
Issue-Commit: 25f3d93a0aee327a3485d2af6856558bd8b2fd9e

# Manage AppSync Events APIs and channel namespaces

> Identified against commit `25f3d93a0aee327a3485d2af6856558bd8b2fd9e`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports Events APIs and channel namespaces, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 12-events-apis-and-namespaces.log:1–36,111–136 and 13-channel-namespaces.log:11–46.
ListApis returned the Events API. UpdateApi replaced its event configuration. A namespace created by name appeared under its parent.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Use local CreateApi with name Events and API_KEY as the provider and connection, default publish and default subscribe modes.
3. Use local CreateChannelNamespace with the Events API ID and name news. Open APIs and Channel namespaces in Studio.

## Expected
List, inspect, create, update and delete Events APIs and their namespaces. Show persisted authorization and handler settings. Manage API tags and reach shared key and data source workflows for the selected API.

## Out of scope
Publishing events, opening subscriptions or invoking handlers.
