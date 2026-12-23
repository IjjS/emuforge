Issue-Id: 847
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|appsync.domains|screens
Issue-Check-Ids:
Issue-Commit: b8e5242f3dfd4c82d40152d734cc2eed1f89a08a

# Manage AppSync custom domains and API associations

> Identified against commit `b8e5242f3dfd4c82d40152d734cc2eed1f89a08a`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The local aws-emulator supports custom domains and API associations, but the AppSync screens delivered in #103 do not let developers manage them.

## Evidence
Local aws-emulator 1.0.1354, #103 worktree under output/logs/appsync-requirement/ in 14-domain-names.log:6–36 and 14b-domain-association-settled.log:11–26,56–81,96–101.
A synthetic certificate ARN worked. Associations progressed from PROCESSING to SUCCESS and could be reassigned or removed.

## Steps to Reproduce
1. Start Studio and the engine against a fresh loopback emulator. Use the same region for direct emulator calls and Studio.
2. Create a GraphQL API named Demo with API_KEY authentication in Studio.
3. Call local CreateDomainName for demo.example.test with certificateArn arn:aws:acm:us-east-1:000000000000:certificate/00000000-0000-4000-8000-000000000001. Open Domain names in Studio.

## Expected
List, inspect, create, update and delete domains. Associate a GraphQL or Events API, inspect status, reassign and disassociate with results matching GetApiAssociation.

## Out of scope
Issuing certificates, changing DNS or contacting returned endpoints.
