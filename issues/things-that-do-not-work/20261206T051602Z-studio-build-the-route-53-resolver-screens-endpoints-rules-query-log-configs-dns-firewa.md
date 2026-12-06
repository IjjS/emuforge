Issue-Id: 802
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53resolver|service-screens
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Build the Route 53 Resolver screens: endpoints, rules, query log configs, DNS Firewall and Outpost resolvers

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Route 53's group "Route 53 Resolver" (issue 77, `services/route53/entries.ts`, sub-service `/aws/route53/route-53-resolver`) holds twelve entries and no screen: resolver endpoints and their IP addresses, resolver rules and their associations, resolver query log configs and their associations, firewall domain lists and their domains, firewall rule groups, their rules and their associations, and Outpost resolvers. Each path shows the area's entry page, which says "Studio has no screen for this yet." The emulator answers every operation of the model `route53resolver`.

Issue 435 names two of these lists ("DNS firewall": rule groups, domain lists) from the VPC console's navigation; the requirement of whichever is planned first says where they live, and the other is read with it.

Reference: the AWS console's Route 53 Resolver and DNS Firewall screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses, and cuts the issue by resource group if it is more than one issue's work.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- All 68 operations of `route53resolver` were called; none answers 501 (Part A, "route53resolver", "Operations that answered 501").
- Every list read answers 200 and every maker answers 200: `ListResolverEndpoints` and `CreateResolverEndpoint`, `ListResolverEndpointIpAddresses` and `AssociateResolverEndpointIpAddress`, `ListResolverRules` and `CreateResolverRule`, `ListResolverRuleAssociations` and `AssociateResolverRule`, `ListResolverQueryLogConfigs` and `CreateResolverQueryLogConfig`, `ListResolverQueryLogConfigAssociations` and `AssociateResolverQueryLogConfig`, `ListFirewallDomainLists` and `CreateFirewallDomainList`, `ListFirewallDomains` and `UpdateFirewallDomains`, `ListFirewallRuleGroups` and `CreateFirewallRuleGroup`, `ListFirewallRules` and `CreateFirewallRule`, `ListFirewallRuleGroupAssociations` and `AssociateFirewallRuleGroup`, `ListOutpostResolvers` and `CreateOutpostResolver` (Part A, "route53resolver", "List reads", `route53-probe-1a-route53resolver.log:154` to `:280`).
- The reads of one, the updates, the deletes, the disassociations, the three resource policies and the tags answer 200; `UpdateOutpostResolver` answered 400 `ConflictException` on the probe's call (`:505`); `GetOutpostResolver` of an id that does not exist answered 200 (`:433`).
- `ListFirewallConfigs`, `ListResolverConfigs` and `ListResolverDnssecConfigs` answer 200 and are a VPC's settings, changed by `Update*` only (`:253`, `:262`, `:271`).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a resolver rule outside Studio.
2. Open `/aws/route53/route-53-resolver/resolver-rules` in Studio.
3. The page says "Studio has no screen for this yet."; no screen lists, makes, reads, changes or deletes one.

## Expected
- Each kind of the group has a list of what the emulator holds and, where it has more than a row's worth, a page for one; a scoped kind is shown inside its parent and its entry names where.
- One of each can be created, changed and deleted, and an association made and removed, as far as the emulator answers.
- A VPC's resolver settings (firewall, resolver, DNSSEC validation) are shown and changed where a developer meets them.
- No sentence says a query was resolved, forwarded or blocked: the emulator serves no DNS.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
The VPC screens themselves. Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
