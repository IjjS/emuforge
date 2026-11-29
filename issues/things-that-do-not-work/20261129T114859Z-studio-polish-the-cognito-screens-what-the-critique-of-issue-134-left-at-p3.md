Issue-Id: 717
Issue-Severity: LOW
Issue-Module: studio
Issue-Kind: gap
Issue-Source: plan
Issue-Key: studio|cognito|critique-polish
Issue-Check-Ids:
Issue-Commit: 44599b21cf884715450f3aa8c9bf4f149ad4e5e4

# Polish the Cognito screens: what the critique of issue 134 left at P3

> Identified against commit `44599b21cf884715450f3aa8c9bf4f149ad4e5e4`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

The Cognito screens of issue 134 (user pools, a pool's users, a pool's clients; all under
`studio/src/providers/aws/area/services/cognito/`) passed the impeccable critique with no P0, P1 or P2. Its second
scoring left these P3 findings, none of which hides or misstates anything:

Pools
- A pool's page shows "Verified automatically" with the raw value (`email`) and "-" when none
  (`components/pool-details.tsx`, `format.ts`).
- On a pool whose MFA is not off, the reason "Edit" is unavailable is a tooltip on hover or focus only; at 390 wide a
  touch user does not see it on the page (`pages/user-pool-page.tsx`).
- At 390 wide the pools list's "Created" and "Last changed" are reached only by scrolling the table sideways
  (`pages/user-pool-list-page.tsx`).

Users
- A user's page names the user by its UUID alone in its flash messages in a pool whose users sign in with an email
  (`pages/user-page.tsx`).
- At 390 wide "Create user" and a user's page show no pool name (the crumb collapses and there is no subtitle).
- In a pool whose users sign in with an email the list's filter starts on "Username", which is a UUID there.
- "Create user": the temporary password is optional and its label does not say so.

Clients
- At 390 wide a long flow name on a client's page wraps so that its `ALLOW_` value stands on a line of its own, spaced
  like another flow (`pages/client-page.tsx`).
- A client's page leaves out the one-line description of each flow that the forms show.
- "Other settings" on a client's page can draw as an empty box for a client that has none of them (read from the
  source; no capture shows it).
- On "Edit user pool client" an empty ID token field beside a preselected unit ("hours") reads as half filled
  (`components/client-form-fields.tsx`).

The third scoring (at `866179974`) added:
- Pools: the edit form's line saying the sign-in settings cannot be changed is body-size text spaced like a field,
  not a field description (`components/pool-form-fields.tsx`).
- Users: at 390 wide the delete dialog's title leaves its "?" alone on a line (`components/delete-user-dialog.tsx`).
- Users: the email is labelled ("Email …") in the delete dialog and bare in "Set password" and "Edit attributes".
- Clients: the forms' access token hint says only "Leave empty for the emulator's default." while the client's page
  states the 1 hour (`client-form.ts`, `components/client-form-fields.tsx`).
- Clients: "tokens then expire in 1 hour" on the access token's row would be plainer as "access tokens"
  (`client-format.ts`).
- Users (fourth scoring, at `6fe62735b`): the password rules read differently on "Create user" and in "Set password"
  (which adds "No spaces."); one helper for both (`pages/create-user-page.tsx`,
  `components/set-password-dialog.tsx`).

The fifth scoring (users and clients, at `db25f6e3f`) added:
- Users: at 390 wide the user page's attributes table breaks `email_verified` inside the word (`pages/user-page.tsx`).
- Users: the filter's "Find users by" label sits lower than the "Text" label (`components/user-filter.tsx`).
- Users: in "Edit attributes" at 1280 each attribute's name sits slightly above the centre of its input
  (`components/attribute-rows.tsx`).
- Clients: every selected flow token of the forms repeats "The emulator stores this flow."; the sentence could stay
  in the dropdown alone (`components/client-form-fields.tsx`).
- Clients: the delete field's placeholder "delete" looks already filled in (`components/delete-client-dialog.tsx`).
- Users (seventh scoring, at `e1629def3`): at 390 wide the users list shows only Username and Email and nothing
  hints that the table scrolls sideways to its other columns (`pages/user-list-page.tsx`).

## Evidence

The critique's second scoring of `feat/134` at `44599b21c` (pools 29/40, users 28/40, clients 29/40), on the built app
against aws-emulator 1.0.757 at 1280 and 390 wide. Its review and captures are in the main checkout's working files
of issue 134 (`.pm/issue-134/review-final.md`, outside git).

## Steps to Reproduce

1. Start EmuForge with a fresh emulator; make a user pool whose users sign in with an email, a user in it and a
   client with no token validity set, with the AWS CLI.
2. Open the pool's page, its users, the user's page and the client's page at 1280 and at 390 wide.
3. Each line of the description shows on the page it names.

## Expected

- Each finding above is either changed or answered with a reason in the issue's decisions; a page's wording that a
  confirmed check of issue 134 holds is changed only with that check.
- The screens pass the critique again (`studio/references/critique.md`).

## Out of scope

Any new resource, action or field (issues 708 to 713). Naming a pool in the crumbs from a read (issue 715). The side
navigation's mark (issue 716). Any engine change. Anything sent to real AWS.
