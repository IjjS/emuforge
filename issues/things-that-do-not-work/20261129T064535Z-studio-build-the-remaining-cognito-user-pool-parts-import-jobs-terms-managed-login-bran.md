Issue-Id: 712
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito|import-terms-branding-risk
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build the remaining Cognito user pool parts: import jobs, terms, managed login branding, UI customization, risk and log delivery

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
`/aws/cognito/terms` shows the area's "no screen yet" page, and nothing of a pool's import jobs, managed login branding, UI customization, risk configuration or log delivery configuration is shown. The emulator stores each.

Reference: the AWS console's Amazon Cognito screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the user pool screens of issue 134 are: screens of the AWS area in `services/cognito/`, under the pool gate where they belong to a pool, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.757 (release 2026.11.28) on a probe emulator of its own, signed with that emulator's files, while planning issue 134 (logs under `.pm/issue-134/probe/` in the main checkout, outside git):

- Import jobs: `ListUserImportJobs` (needs `MaxResults`), `CreateUserImportJob`, `DescribeUserImportJob` answer 200; `StartUserImportJob` and `StopUserImportJob` answer precondition errors; `GetCSVHeader` answers 200.
- Terms: `ListTerms`, `CreateTerms` (with a client of the pool) answer 200.
- `CreateManagedLoginBranding`, `SetUICustomization`, `SetRiskConfiguration`, `SetLogDeliveryConfiguration`, `GetSigningCertificate` answer 200.
- All in `probe-3.short`; none answered 501. No probe showed any of these change another answer of the emulator.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a user pool, a client and terms for it with the AWS CLI.
2. Open `/aws/cognito/terms`.
3. The page says there is no screen yet.

## Expected
- The requirement says, from probes, which of these the emulator does something with and which it only stores, and builds screens for the tasks a developer does with them locally.
- A pool's terms and import jobs are listed under the pool and can be created; the entry "Terms" leads to a screen.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Cognito follow-ups of issue 134 hold.
