Issue-Id: 801
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53|delegation-sets-cidr-traffic-policies
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Build the Route 53 reusable delegation set, CIDR collection and traffic policy screens

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Six of Route 53's entries (issue 77, `services/route53/entries.ts`) have no screen: "Reusable delegation sets", "CIDR collections" and "CIDR blocks", "Traffic policies", "Traffic policy versions" and "Traffic policy instances". Each path shows the area's entry page, which says "Studio has no screen for this yet." The emulator holds all of them. "Create hosted zone" (issue 77) cannot name a reusable delegation set either.

Reference: the AWS console's Route 53 screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area in `services/route53/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses. The requirement may cut this issue by resource group if it is more than one issue's work.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- Reusable delegation sets: `CreateReusableDelegationSet` 201, `ListReusableDelegationSets`, `GetReusableDelegationSet` and `GetReusableDelegationSetLimit` 200, `DeleteReusableDelegationSet` 200 (Part A, `route53-probe-1a-route53.log:28`, `:159`, `:384`, `:392`, `:670`).
- CIDR collections: `CreateCidrCollection` 201, `ListCidrCollections` 200, `ChangeCidrCollection` 200 for a `PUT` and a `DELETE_IF_EXISTS` of a location's blocks, `ListCidrBlocks` and `ListCidrLocations` 200, `DeleteCidrCollection` 200 (`:46`, `:175`, `:55`, `:619`, `:183`, `:191`, `:628`).
- Traffic policies: `CreateTrafficPolicy` and `CreateTrafficPolicyVersion` 201, `ListTrafficPolicies`, `ListTrafficPolicyVersions` and `GetTrafficPolicy` 200, `UpdateTrafficPolicyComment` 200, `DeleteTrafficPolicy` 200 (`:64`, `:73`, `:232`, `:264`, `:400`, `:486`, `:595`, `:603`).
- Traffic policy instances: `CreateTrafficPolicyInstance` 201, `ListTrafficPolicyInstances`, `…ByHostedZone`, `…ByPolicy`, `GetTrafficPolicyInstance` and `GetTrafficPolicyInstanceCount` 200, `UpdateTrafficPolicyInstance` and `DeleteTrafficPolicyInstance` 200 (`:82`, `:240`, `:248`, `:256`, `:408`, `:416`, `:495`, `:587`).
- No operation of the model `route53` answers 501 (Part A, "Operations that answered 501").

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a CIDR collection and a traffic policy outside Studio.
2. Open `/aws/route53/cidr-collections` and `/aws/route53/traffic-policies` in Studio.
3. Each page says "Studio has no screen for this yet."; no screen lists, makes, reads, changes or deletes one.

## Expected
- Each of the three groups has a list of what the emulator holds and a page for one: a delegation set with its name servers; a CIDR collection with its locations and their blocks; a traffic policy with its versions and its instances.
- One of each can be created and deleted, a collection's blocks changed, a policy given a new version and comment, and an instance changed, as far as the emulator answers.
- The scoped entries ("CIDR blocks", "Traffic policy versions") name where they are shown.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
A record's CIDR routing (the follow-up on alias and routed records). Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
