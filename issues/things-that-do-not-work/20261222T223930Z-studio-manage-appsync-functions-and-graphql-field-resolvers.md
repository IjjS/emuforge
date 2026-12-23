Issue-Id: 843
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.functions-resolvers|screens
Issue-Check-Ids:
Issue-Commit: 9c4a6f6bb9bf25ded3f10e8f85b2f1412a52c18b

# Manage AppSync functions and GraphQL field resolvers

> Identified against commit `9c4a6f6bb9bf25ded3f10e8f85b2f1412a52c18b`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports functions and field resolvers, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 09b-functions-resolvers-clean.log:41–76,206 and 10-function-minimal-cache-evaluate.log:116–131.
ListFunctions returned created functions. Deleting one in a pipeline returned 400. Both evaluation calls returned 200 even on invalid input.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio.
3. Use local CreateDataSource for a NONE source named Local. Call CreateFunction with name DemoFn, dataSourceName Local and functionVersion 2018-05-29. Look for DemoFn in Functions.

## Expected
List, inspect, create, update and delete functions and resolvers. Find resolvers by type and function and show dependency errors. Display the actual EvaluateCode and EvaluateMappingTemplate results including errors.

## Out of scope
Running GraphQL operations or executing code in the browser.
