Issue-Id: 803
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53profiles|service-screens
Issue-Check-Ids:
Issue-Commit: 678dbf4e3b262d181abc440e02cd78f37334a00c

# Build the Route 53 Profiles screens: profiles, their associations and their resource associations

> Identified against commit `678dbf4e3b262d181abc440e02cd78f37334a00c`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
Route 53's group "Route 53 Profiles" (issue 77, `services/route53/entries.ts`, sub-service `/aws/route53/route-53-profiles`) holds three entries and no screen: "Profiles", "Profile associations" and "Profile resource associations". Each path shows the area's entry page, which says "Studio has no screen for this yet." The emulator answers every operation of the model `route53profiles`.

Reference: the AWS console's Route 53 Profiles screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the screens of issue 77 are: screens of the AWS area, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.1046 (release 2026.12.04) on a probe emulator of its own, signed with that emulator's files, while planning issue 77 (the analyst's answer `.pm/issue-77/analysis-route53-probe-1.md` with its parts, logs under `.pm/issue-77/probe/logs/` in the main checkout, outside git):

- All 16 operations of `route53profiles` were called; none answers 501 (Part A, "route53profiles", "Operations that answered 501").
- `CreateProfile`, `ListProfiles`, `GetProfile` and `DeleteProfile` answer 200 (`route53-probe-1a-route53profiles.log:1`, `:37`, `:69`, `:126`).
- `AssociateProfile` (to a VPC), `ListProfileAssociations`, `GetProfileAssociation` and `DisassociateProfile` answer 200 (`:10`, `:45`, `:77`, `:118`).
- `AssociateResourceToProfile`, `ListProfileResourceAssociations` (by `ProfileId`), `GetProfileResourceAssociation`, `UpdateProfileResourceAssociation` and `DisassociateResourceFromProfile` answer 200 (`:19`, `:53`, `:85`, `:93`, `:110`).
- `TagResource` and `UntagResource` answer 204, `ListTagsForResource` 200 (`:28`, `:102`, `:61`).

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a profile outside Studio.
2. Open `/aws/route53/route-53-profiles/profiles` in Studio.
3. The page says "Studio has no screen for this yet."; no screen lists, makes, reads or deletes one.

## Expected
- The list shows the profiles the emulator holds and opens one; a profile can be created, tagged and deleted.
- A profile's page shows the VPCs it is associated with and the resources associated to it; an association of either kind can be made, a resource association changed, and either removed.
- The entries "Profile associations" and "Profile resource associations" list theirs or name where they are shown.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
The VPC screens. Any engine change. Anything sent to real AWS. What the other Route 53 follow-ups of issue 77 hold.
