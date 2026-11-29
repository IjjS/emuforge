Issue-Id: 713
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|cognito|client-secrets-sign-in-reset
Issue-Check-Ids:
Issue-Commit: 60cd3a9fcf8f49319ef707dfb7a739e45f1892d2

# Add to the Cognito screens: a client's secrets, trying a sign-in, resetting a password

> Identified against commit `60cd3a9fcf8f49319ef707dfb7a739e45f1892d2`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
The screens of issue 134 show a client's secret but cannot add or delete one, cannot try a sign-in as a user through a client, and cannot reset a user's password. A developer checking a local sign-in has to leave Studio for the AWS CLI, and for a client with a secret has to compute `SECRET_HASH` by hand.

Reference: the AWS console's Amazon Cognito screens for structure and vocabulary, read for UX only, and the same request sent straight to aws-emulator. Built the way the user pool screens of issue 134 are: screens of the AWS area in `services/cognito/`, under the pool gate where they belong to a pool, calls through the engine. Before anything is designed, the requirement calls the emulator again for every operation it uses.

## Evidence
Called on aws-emulator 1.0.757 (release 2026.11.28) on a probe emulator of its own, signed with that emulator's files, while planning issue 134 (logs under `.pm/issue-134/probe/` in the main checkout, outside git):

- `ListUserPoolClientSecrets` (ids and dates, no value), `AddUserPoolClientSecret` (also gives a secret to a client made without one; at most 2), `DeleteUserPoolClientSecret` (never the only one) answer (`probe-3.short`).
- `AdminInitiateAuth` `ADMIN_USER_PASSWORD_AUTH` and `InitiateAuth` `USER_PASSWORD_AUTH` answer tokens when the client's flows allow them and 400 when they do not; `ExpiresIn` follows the client's access token validity (`probe-7.log`).
- Through a client with a secret, a sign-in without `SECRET_HASH` is 400 `NotAuthorizedException` "… configured with secret but SECRET_HASH was not received", with the right hash 200, with a wrong one 400 "Unable to verify secret hash …" (`probe-9.log` 4).
- `AdminResetUserPassword` and an auth flow other than the two password flows were not probed.

## Steps to Reproduce
1. Start EmuForge with a fresh emulator; make a user pool, a client with a secret and a user with a permanent password.
2. Open the client's page and the user's page.
3. Neither offers a sign-in to try, the client's page cannot add a secret, the user's page cannot reset the password.

## Expected
- A client's secrets are listed; one can be added and deleted within the emulator's limits, a new secret shown on request only.
- A developer can try a sign-in as a user through a client from Studio and sees the emulator's answer (tokens' kinds and expiry, a challenge, or the refusal with its reason); for a client with a secret Studio computes the hash. No token or secret reaches a title, a crumb, a flash or a log.
- A user's password can be reset, with the status the emulator then gives shown.
- Resources made outside Studio appear; every read goes to the emulator through the engine, never a browser cache.
- Loading, empty, not found, the emulator not reachable and an operation answered 501 each have their own state in EmuForge's own words.
- The screens pass the critique (`studio/references/critique.md`).

## Out of scope
Any engine change. Anything sent to real AWS. What the other Cognito follow-ups of issue 134 hold.
