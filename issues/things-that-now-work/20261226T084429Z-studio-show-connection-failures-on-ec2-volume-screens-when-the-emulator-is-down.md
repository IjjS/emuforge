Issue-Id: 868
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|ec2.volumes|disconnected-loading
Issue-Check-Ids: studio-unit:src/providers/aws/area/services/ec2/pages/volume-list-page.test.tsx studio-unit:src/providers/aws/area/services/ec2/pages/volume-page.test.tsx studio-unit:src/providers/aws/area/services/ec2/pages/create-volume-page.test.tsx
Issue-Commit: c928b371482d1562a044fbaa33fc06a9fe7f4c00

# Show connection failures on EC2 volume screens when the emulator is down

> Identified against commit `c928b371482d1562a044fbaa33fc06a9fe7f4c00`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
After Studio knows the emulator is unavailable, EC2 Volumes still indicates a pending read. Volume detail treats the same state as loading and Create volume disables submission without explaining the unavailable read. The AWS area's connection and failure states distinguish a failed connection from one still being checked.

## Evidence
Static trace from the #560 critique, not a browser reproduction. From studio/src/providers/aws/area run
`rg -n 'down \?|endpoint === undefined|loading:' services/ec2/pages/*volume*page.tsx services/ec2/volume-queries.ts components/use-token-listing.ts`.
The list, detail and form pass an undefined endpoint when disconnected (volume-list-page.tsx:113, volume-page.tsx:379, create-volume-page.tsx:358). use-token-listing.ts:182 reports loading for that endpoint, volume-queries.ts:94 does the same for detail, and create-volume-page.tsx:205 disables submission.

## Steps to Reproduce
1. Connect Studio to a fresh local emulator. Create a volume and save its detail URL.
2. Stop the emulator while keeping Studio and the engine running. Wait for the connection check to report the failure.
3. Visit /aws/ec2/volumes, the saved detail URL and Create volume. Inspect the read states and unavailable actions.
4. Reconnect and check that the screens read current data.

## Expected
A known connection failure has a visible explanation and a route to Connection status. Failed reads offer recovery instead of staying in a loading state. On reconnect the current resource or choices are read again.

## Out of scope
Changes to volume operations, other EC2 resources or the engine.
