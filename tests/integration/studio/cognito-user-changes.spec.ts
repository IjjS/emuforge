// What a user's page (S7) changes: the password, the confirmation, disabling and enabling, the attributes, and
// deleting a user from the list (S5) and from its page, with the password and the attribute the emulator refuses, in
// the built app in front of a real engine and emulator (test-criteria.md, issue 134).
//
// `studio.cognito-user-set-password-and-sign-in`, `studio.cognito-user-password-refused-by-the-policy`,
// `studio.cognito-confirm-signed-up-user`, `studio.cognito-disable-and-enable-user`,
// `studio.cognito-edit-user-attributes`, `studio.cognito-delete-user-from-the-list`,
// `studio.cognito-delete-user-from-its-page`.
//
// Each check names its pools with its own prefix `<p>` and deletes every pool under it, with its users and clients,
// when it ends (`CognitoSeeded`). A sign-in from outside is the check's own `AdminInitiateAuth` (`signIn`). A
// password a check types is registered for redaction before it is used and is never written to a message. What the
// emulator holds is read directly. Words, direct calls and readers: `services/cognito/cognito.ts`.

import type { Locator, Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { register } from './support/secrets';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  CognitoSeeded,
  CONFIRM,
  confirmWith,
  constraintOf,
  DELETE,
  deleteUserHeading,
  dialogHeader,
  dialogOf,
  DISABLE,
  disabledReason,
  ENABLE,
  eventually,
  expectFlash,
  expectPairValues,
  expectShown,
  expectUsernames,
  field,
  finish,
  heldPool,
  heldUser,
  listOf,
  ONLY_UNCONFIRMED,
  open,
  openUser,
  passwordSet,
  policyOf,
  screen,
  SET_PASSWORD,
  signIn,
  userConfirmed,
  userDeleted,
  studioStatusText,
  userDisabled,
  userEnabled,
  USERS,
  usersDirect,
  usersPath,
} from './services/cognito/cognito';

const PASSWORD = 'Password';

// Passwords the default policy allows (8 characters, the four kinds), and one too short for a policy of 12.
const FIRST_PASSWORD = 'Plain-Pool-Pass-1!';
const SECOND_PASSWORD = 'Other-Pool-Pass-2?';
const SHORT_PASSWORD = 'Aa1!aaaa';
register([FIRST_PASSWORD, SECOND_PASSWORD, SHORT_PASSWORD]);

/** On a user's page: presses "Set password" and waits for its dialog. */
async function openSetPassword(page: Page, username: string): Promise<Locator> {
  await screen(page).button(SET_PASSWORD).click(ACTION);
  await expectShown(dialogHeader(page), [`Set password for ${username}`], 'the dialog names the user');
  return dialogOf(page);
}

test('studio.cognito-user-set-password-and-sign-in', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-in');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-in-pool`);
  const client = await seeded.signInClient(pool.id, `${p}-in-client`);
  const username = await seeded.user(pool.id, `${p}-in`);

  await lines.line(
    'Open the user\'s page → the status "Force change password"; "Confirm" is unavailable with "Only a user that signed up and is not confirmed yet can be confirmed."',
    async () => {
      const s = screen(page);
      await openUser(page, pool.id, username);
      await expectPairValues(s.main, { Status: 'Force change password' });
      await expect(s.button(CONFIRM), '"Confirm" is unavailable').toBeDisabled();
      await s.button(CONFIRM).hover(ACTION);
      await expectShown(disabledReason(page), [ONLY_UNCONFIRMED], 'the reason "Confirm" gives');
    },
  );

  await lines.line(
    '"Set password": the dialog shows the pool\'s policy and "Permanent" chosen; enter a password the policy allows and set it → the dialog closes, "Password of `<p>-in` set." is shown and the status is "Confirmed"',
    async () => {
      const s = screen(page);
      await openUser(page, pool.id, username);
      const dialog = await openSetPassword(page, username);
      await expectShown(
        constraintOf(field(dialog, PASSWORD)),
        [`${policyOf(await heldPool(ctx, port, pool.id))} No spaces.`],
        "the pool's policy in the dialog",
      );
      await expect(dialog.getByRole('radio', { name: 'Permanent', exact: true }), '"Permanent" is chosen').toBeChecked();
      await dialog.getByLabel(PASSWORD, { exact: true }).fill(FIRST_PASSWORD, ACTION);
      await answered(page, 'AdminSetUserPassword', () =>
        dialog.getByRole('button', { name: SET_PASSWORD, exact: true }).click(ACTION),
      );
      await expect(dialogOf(page), 'the dialog closes').toHaveCount(0);
      await expectFlash(page, 'success', passwordSet(username));
      await expectPairValues(s.main, { Status: 'Confirmed' });
    },
  );

  await lines.line('A sign-in from outside as `<p>-in` with that password answers tokens', async () => {
    const answer = await signIn(ctx, port, pool.id, client.id, username, FIRST_PASSWORD);
    expect({ status: answer.status, tokens: answer.tokens }, 'the sign-in from outside').toEqual({
      status: 200,
      tokens: true,
    });
  });

  await lines.line(
    '"Set password" again, choose "Temporary", another allowed password, set → the status the page shows is Studio\'s word for the status the emulator reports, and a sign-in from outside with it answers no tokens and a challenge',
    async () => {
      const statusText = await studioStatusText(ctx);
      const s = screen(page);
      await openUser(page, pool.id, username);
      const dialog = await openSetPassword(page, username);
      await dialog.getByRole('radio', { name: 'Temporary', exact: true }).check(ACTION);
      await dialog.getByLabel(PASSWORD, { exact: true }).fill(SECOND_PASSWORD, ACTION);
      await answered(page, 'AdminSetUserPassword', () =>
        dialog.getByRole('button', { name: SET_PASSWORD, exact: true }).click(ACTION),
      );
      await expect(dialogOf(page), 'the dialog closes').toHaveCount(0);
      await expectFlash(page, 'success', passwordSet(username));
      await expectPairValues(s.main, { Status: statusText((await heldUser(ctx, port, pool.id, username)).status) });
      const answer = await signIn(ctx, port, pool.id, client.id, username, SECOND_PASSWORD);
      expect(
        {
          status: answer.status,
          tokens: answer.tokens,
          challenge: answer.challenge !== undefined && answer.challenge !== '',
        },
        'the sign-in from outside with the temporary password: no tokens, and a challenge',
      ).toEqual({ status: 200, tokens: false, challenge: true });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-confirm-signed-up-user', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-self');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-self-pool`);
  const client = await seeded.client(pool.id, `${p}-self-client`);
  const username = `${p}-self`;
  await seeded.signUp(client.id, username, FIRST_PASSWORD);

  await lines.line(
    'Open the user\'s page → the status "Unconfirmed"; "Confirm" → "User `<p>-self` confirmed." and the status "Confirmed"; each is Studio\'s word for the status the emulator reports then',
    async () => {
      const s = screen(page);
      const statusText = await studioStatusText(ctx);
      expect(
        statusText((await heldUser(ctx, port, pool.id, username)).status),
        "Studio's word for the status after the sign-up, read directly",
      ).toBe('Unconfirmed');
      await openUser(page, pool.id, username);
      await expectPairValues(s.main, { Status: 'Unconfirmed' });
      await answered(page, 'AdminConfirmSignUp', () => s.button(CONFIRM).click(ACTION));
      await expectFlash(page, 'success', userConfirmed(username));
      await expectPairValues(s.main, { Status: 'Confirmed' });
      expect(
        statusText((await heldUser(ctx, port, pool.id, username)).status),
        "Studio's word for the status of the user, read directly",
      ).toBe('Confirmed');
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-disable-and-enable-user', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-off');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-off-pool`);
  const client = await seeded.signInClient(pool.id, `${p}-off-client`);
  const username = await seeded.user(pool.id, `${p}-off`);
  await seeded.setPassword(pool.id, username, FIRST_PASSWORD);

  await lines.line(
    'On the user\'s page "Disable" → "User `<p>-off` disabled.", the page shows "Disabled", the emulator reports the user not enabled, and a sign-in from outside is refused',
    async () => {
      const s = screen(page);
      await openUser(page, pool.id, username);
      await expectPairValues(s.main, { Enabled: 'Enabled' });
      await answered(page, 'AdminDisableUser', () => s.button(DISABLE).click(ACTION));
      await expectFlash(page, 'success', userDisabled(username));
      await expectPairValues(s.main, { Enabled: 'Disabled' });
      expect((await heldUser(ctx, port, pool.id, username)).enabled, 'whether the user is enabled, directly').toBe(
        false,
      );
      const answer = await signIn(ctx, port, pool.id, client.id, username, FIRST_PASSWORD);
      expect(
        { refused: answer.status !== 200, tokens: answer.tokens },
        'the sign-in from outside as the disabled user',
      ).toEqual({ refused: true, tokens: false });
    },
  );

  await lines.line(
    '"Enable" → "User `<p>-off` enabled.", "Enabled", and a sign-in from outside answers tokens',
    async () => {
      const s = screen(page);
      await openUser(page, pool.id, username);
      await expectPairValues(s.main, { Enabled: 'Disabled' });
      await answered(page, 'AdminEnableUser', () => s.button(ENABLE).click(ACTION));
      await expectFlash(page, 'success', userEnabled(username));
      await expectPairValues(s.main, { Enabled: 'Enabled' });
      const answer = await signIn(ctx, port, pool.id, client.id, username, FIRST_PASSWORD);
      expect({ status: answer.status, tokens: answer.tokens }, 'the sign-in from outside').toEqual({
        status: 200,
        tokens: true,
      });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-delete-user-from-the-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-ugo');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-ugo-pool`);
  const go = await seeded.user(pool.id, `${p}-go`);
  const stay = await seeded.user(pool.id, `${p}-stay`);

  await lines.line(
    'On Users select `<p>-go`, "Delete", type `delete`, delete → "User `<p>-go` deleted." is shown, the list shows `<p>-stay` and not `<p>-go`, and a direct `ListUsers` of the pool holds `<p>-stay` and no `<p>-go`',
    async () => {
      const s = listOf(page);
      await open(page, usersPath(pool.id), USERS);
      await expectUsernames(page, [go, stay], 'both users before the delete');
      await s.radio(go).check(ACTION);
      await s.button(DELETE).click(ACTION);
      await expectShown(dialogHeader(page), [deleteUserHeading(go)], 'the dialog names the user');
      await answered(page, 'AdminDeleteUser', () => confirmWith(page, 'delete', DELETE));
      await expectFlash(page, 'success', userDeleted(go));
      await expect(dialogOf(page), 'the dialog after the delete').toHaveCount(0);
      await expectUsernames(page, [stay], 'the list after the delete');
      expect(
        await eventually(
          5_000,
          async () => (await usersDirect(ctx, port, pool.id)).map((user) => user.username),
          (names) => !names.includes(go),
        ),
        'the users of the pool, directly',
      ).toEqual([stay]);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------
