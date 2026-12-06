Issue-Id: 799
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53.zone|vpc-associations
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Associate and disassociate a private Route 53 hosted zone's VPCs and manage its association authorizations

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A hosted zone's page (issue 77) shows a private zone's VPCs as the emulator returns them and changes none: a VPC is chosen once, at "Create hosted zone". The page cannot associate another VPC, disassociate one, or show, make and delete the zone's VPC association authorizations; the entry "VPC association authorizations" (`services/route53/entries.ts`) has no place where they are shown.

Reference: the AWS console's Route 53 screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area in `services/route53/`, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- `AssociateVPCWithHostedZone` answers 200 with a `ChangeInfo`, and `GetHostedZone` then lists the VPC; a VPC of another region answers 200; the same VPC again answers 200; a VPC that does not exist is 401 `NotAuthorizedException`; a public zone is 400 `PublicZoneVPCAssociation` (Part B, item 9, `route53-probe-1b-9-vpc.log:18` to `:97`).
- `DisassociateVPCFromHostedZone` answers 200; a VPC that is not associated is 404 `VPCAssociationNotFound`; the last VPC is 400 `LastVPCAssociation` (`:107` to `:153`).
- `CreateVPCAssociationAuthorization` answers 200 and changes nothing of the zone's `VPCs`; `ListVPCAssociationAuthorizations` answers 200 with them; `DeleteVPCAssociationAuthorization` answers 200, and 404 `VPCAssociationAuthorizationNotFound` the second time (`:161` to `:237`).
- `ListHostedZonesByVPC` answers 200 with the zones of a VPC (`:43`).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make two VPCs and a private hosted zone with the first.
2. Open the zone's page in Studio.
3. The first VPC is shown; no action associates the second, disassociates one or shows an authorization.

## Expected
- A private zone's page associates a VPC the emulator holds, of any region, and disassociates one; the last VPC's refusal is shown with its reason.
- A zone's association authorizations are shown, made and deleted, and the entry "VPC association authorizations" names where.
- A public zone offers none of these.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
The EC2 and VPC screens. Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
