Issue-Id: 804
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53domains|service-screens
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Build the Route 53 Domains screens for the operations the emulator answers

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Route 53's group "Route 53 Domains" (issue 77, `services/route53/entries.ts`, sub-service `/aws/route53/route-53-domains`) holds the entry "Domains" and no screen: its path shows the area's entry page, which says "Studio has no screen for this yet." Of the model `route53domains`' 34 operations the emulator answers 16 and answers 501 `NotImplemented` for 18.

Reference: the AWS console's Route 53 "Registered domains" screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses; "supported" is decided per operation.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- Answered: `RegisterDomain` 200, `ListDomains` 200, `GetDomainDetail` 200, `DeleteDomain` 200; `CheckDomainAvailability`, `CheckDomainTransferability` and `GetDomainSuggestions` 200; `EnableDomainAutoRenew`, `DisableDomainAutoRenew` and `DisableDomainTransferLock` 200; `ListOperations` and `GetOperationDetail` 200; `ListPrices` and `GetContactReachabilityStatus` 200; `UpdateTagsForDomain` and `ListTagsForDomain` 200 (Part A, "route53domains", "Every operation, every call", `route53-probe-1a-route53domains.log`).
- 501 `NotImplemented`: `AcceptDomainTransferFromAnotherAwsAccount`, `AssociateDelegationSignerToDomain`, `CancelDomainTransferToAnotherAwsAccount`, `DeleteTagsForDomain`, `DisassociateDelegationSignerFromDomain`, `EnableDomainTransferLock`, `PushDomain`, `RejectDomainTransferFromAnotherAwsAccount`, `RenewDomain`, `ResendContactReachabilityEmail`, `ResendOperationAuthorization`, `RetrieveDomainAuthCode`, `TransferDomain`, `TransferDomainToAnotherAwsAccount`, `UpdateDomainContact`, `UpdateDomainContactPrivacy`, `UpdateDomainNameservers`, `ViewBilling` (Part A, "route53domains", "Operations that answered 501").
- The 501 on the wire for this protocol (JSON 1.1): `{"__type":"NotImplemented","message":"operation ViewBilling is scaffolded but not implemented in this emulator"}` (Part B, item 11, `route53-probe-1b-11-wire.log:13`).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; register a domain outside Studio (`RegisterDomain`).
2. Open `/aws/route53/route-53-domains/domains` in Studio.
3. The page says "Studio has no screen for this yet."; no screen lists, registers, reads or deletes one.

## Expected
- The list shows the domains the emulator holds and opens one; a domain's page shows what `GetDomainDetail` returns.
- A domain can be registered and deleted, its auto renew turned on and off, its transfer lock turned off, and its tags added or changed.
- An action whose operation answers 501 is shown as unavailable with "not implemented", never as done and never as an empty result; a tag cannot be removed while `DeleteTagsForDomain` answers 501, and the screen says so.
- No sentence says a domain was registered with a registry: the emulator holds it only.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
The 501 operations themselves: they are the emulator's gap, reported upstream, not an EmuForge issue. Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
