Issue-Id: 709
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito|user-pool-settings
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Build the rest of a Cognito user pool: MFA, custom attributes, triggers, sign-up and verification, domain

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The user pool screens of issue 134 show and edit a pool's name, password policy, deletion protection, tier and tags. The rest of what the emulator holds for a pool is not shown or not editable: MFA, custom attributes, Lambda triggers, who may sign up (`AdminCreateUserConfig`), auto-verified attributes and the verification messages, device and recovery settings, and the pool's domain. A pool whose MFA is not off cannot be edited at all ("Studio cannot edit this user pool yet"), because `UpdateUserPool` cannot keep it.

Reference: the AWS console's Amazon Cognito screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the user pool screens of issue 134 are: screens of the AWS area in `services/cognito/`, under the pool gate where they belong to a pool, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.757 (release 2026.11.28) on a probe emulator of its own, signed with that emulator's files, while planning issue 134 (logs under `.pm/issue-134/probe/` in the main checkout, outside git):

- `SetUserPoolMfaConfig` (software token, `OPTIONAL`) is 200 and `GetUserPoolMfaConfig` reads it back; after it, `UpdateUserPool` built from the pool's read with `MfaConfiguration` as read is 400, and without `MfaConfiguration` it is 200 and sets MFA back to `OFF` (`probe-5.log` 2). `CreateUserPool` and `UpdateUserPool` with `ON` or `OPTIONAL` are 400 without an SMS configuration (`probe-1.short`).
- `AddCustomAttributes` is 200 and the attribute is in the pool's schema afterwards (`probe-3.short`).
- `CreateUserPoolDomain`, `DescribeUserPoolDomain` (`{}` for a missing one), `UpdateUserPoolDomain`, `DeleteUserPoolDomain` answer (`probe-3.short`, "## domains").
- `AutoVerifiedAttributes` and `AdminCreateUserConfig.AllowAdminCreateUserOnly` are stored and read back; no probe showed either change an answer, and `SignUp` in a pool where only administrators create users was not probed.
- None of these answered 501.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a user pool and turn its MFA on with `aws cognito-idp set-user-pool-mfa-config`.
2. Open the pool's page and "Edit": the form's place says Studio cannot edit this user pool yet.
3. The page shows no domain, no triggers and no way to add a custom attribute.

## Expected
- A pool's MFA is shown and can be set; a pool with MFA on can be edited and keeps its MFA.
- Custom attributes can be added; the pool's triggers, sign-up and verification settings are shown, and those the emulator lets change can be changed.
- A pool's domain is shown, created and deleted.
- The requirement says, from probes, which of these settings change an answer of the emulator and which are only stored.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Cognito follow-ups of issue 134 hold.
