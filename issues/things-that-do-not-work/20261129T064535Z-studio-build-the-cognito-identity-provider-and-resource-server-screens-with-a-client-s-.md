Issue-Id: 710
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito|identity-providers-resource-servers
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build the Cognito identity provider and resource server screens, with a client's OAuth settings

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
`/aws/cognito/identity-providers` and `/aws/cognito/resource-servers` show the area's "no screen yet" page, and a client's page and forms (issue 134) leave out its OAuth settings (`CallbackURLs`, `LogoutURLs`, `DefaultRedirectURI`, `AllowedOAuthFlows`, `AllowedOAuthScopes`, `AllowedOAuthFlowsUserPoolClient`, `SupportedIdentityProviders`), which name these resources. The emulator holds all of them.

Reference: the AWS console's Amazon Cognito screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the user pool screens of issue 134 are: screens of the AWS area in `services/cognito/`, under the pool gate where they belong to a pool, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.757 (release 2026.11.28) on a probe emulator of its own, signed with that emulator's files, while planning issue 134 (logs under `.pm/issue-134/probe/` in the main checkout, outside git):

- Identity providers: `ListIdentityProviders`, `CreateIdentityProvider`, `DescribeIdentityProvider`, `DeleteIdentityProvider` answer 200 (`probe-3.short`).
- Resource servers: `ListResourceServers`, `CreateResourceServer`, `DescribeResourceServer`, `UpdateResourceServer`, `DeleteResourceServer` answer 200 (`probe-3.short`).
- A client stores `SupportedIdentityProviders` with a made-up name, and its OAuth members are stored and read back; `UpdateUserPoolClient` resets each one left out (`probe-4.log` 4), which is why issue 134's edit form sends them as read.
- None answered 501.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a user pool, a resource server and a client with callback URLs with the AWS CLI.
2. Open `/aws/cognito/resource-servers`: the page says there is no screen yet.
3. Open the client's page: the callback URLs are not shown.

## Expected
- A pool's identity providers and resource servers are listed under the pool, each opens on its page, each can be created and deleted, a resource server changed.
- A client's page shows its OAuth settings, and its forms offer those the emulator lets change, with scopes and providers chosen from what the pool holds.
- The entries "Identity providers" and "Resource servers" lead to a screen.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Cognito follow-ups of issue 134 hold.
