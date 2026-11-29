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
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { register } from './support/secrets';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  attributesSaved,
  chooseOption,
  codeAndMessage,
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
  EDIT_ATTRIBUTES,
  editorOf,
  ENABLE,
  eventually,
  expectAlert,
  expectEmpty,
  expectFlash,
  expectHeading,
  expectPairValues,
  expectShown,
  expectUsernames,
  failed,
  field,
  finish,
  flashItems,
  heldPool,
  heldUser,
  listOf,
  NO_USERS,
  ONLY_UNCONFIRMED,
  open,
  openUser,
  pairValue,
  passwordPolicy,
  passwordSet,
  policyOf,
  refusalDirect,
  SAVE,
  screen,
  selectOf,
  SET_PASSWORD,
  shownAttributes,
  shownTexts,
  signIn,
  userConfirmed,
  userDeleted,
  userDirect,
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

/** On a user's page: presses "Edit attributes" and waits for its dialog. */
async function openEditAttributes(page: Page, username: string): Promise<Locator> {
  await screen(page).button(EDIT_ATTRIBUTES).click(ACTION);
  await expectShown(dialogHeader(page), [`Edit attributes of ${username}`], 'the dialog names the user');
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
    '"Set password" again, choose "Temporary", another allowed password, set → the status is "Force change password", and a sign-in from outside with it answers the challenge to choose a new password',
    async () => {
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
      await expectPairValues(s.main, { Status: 'Force change password' });
      const answer = await signIn(ctx, port, pool.id, client.id, username, SECOND_PASSWORD);
      expect(
        { status: answer.status, tokens: answer.tokens, challenge: answer.challenge },
        'the sign-in from outside with the temporary password',
      ).toEqual({ status: 200, tokens: false, challenge: 'NEW_PASSWORD_REQUIRED' });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-user-password-refused-by-the-policy', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-pw');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-pw-pool`, { Policies: passwordPolicy({ MinimumLength: 12 }) });
  const username = await seeded.user(pool.id, `${p}-pw`);

  await lines.line(
    "\"Set password\" with a password of 8 characters → the dialog stays open and shows `AdminSetUserPassword` with the emulator's reason (not long enough), the password still entered; the emulator still reports the user `FORCE_CHANGE_PASSWORD`",
    async () => {
      expect(SHORT_PASSWORD.length, 'the password has 8 characters').toBe(8);
      const refusal = await refusalDirect(ctx, port, 'AdminSetUserPassword', {
        UserPoolId: pool.id,
        Username: username,
        Password: SHORT_PASSWORD,
        Permanent: true,
      });
      await openUser(page, pool.id, username);
      const dialog = await openSetPassword(page, username);
      await dialog.getByLabel(PASSWORD, { exact: true }).fill(SHORT_PASSWORD, ACTION);
      await answered(page, 'AdminSetUserPassword', () =>
        dialog.getByRole('button', { name: SET_PASSWORD, exact: true }).click(ACTION),
      );
      await expectAlert(dialog, failed('AdminSetUserPassword'), codeAndMessage(refusal));
      await expect(dialog, 'the dialog stays open').toBeVisible();
      // Compared inside the page, so that no message holds the password.
      expect(
        await dialog.getByLabel(PASSWORD, { exact: true }).evaluate((input, want) => (input as HTMLInputElement).value === want, SHORT_PASSWORD),
        'the password is still entered',
      ).toBe(true);
      await expect(flashItems(page, 'success'), 'no result says the password was set').toHaveCount(0);
      expect((await heldUser(ctx, port, pool.id, username)).status, 'the status of the user, directly').toBe(
        'FORCE_CHANGE_PASSWORD',
      );
    },
  );

  await finish(lines, seeded);
});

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
    'Open the user\'s page → the status "Unconfirmed"; "Confirm" → "User `<p>-self` confirmed." and the status "Confirmed"; the emulator reports the user `CONFIRMED`',
    async () => {
      const s = screen(page);
      expect((await heldUser(ctx, port, pool.id, username)).status, 'the status after the sign-up, directly').toBe(
        'UNCONFIRMED',
      );
      await openUser(page, pool.id, username);
      await expectPairValues(s.main, { Status: 'Unconfirmed' });
      await answered(page, 'AdminConfirmSignUp', () => s.button(CONFIRM).click(ACTION));
      await expectFlash(page, 'success', userConfirmed(username));
      await expectPairValues(s.main, { Status: 'Confirmed' });
      expect((await heldUser(ctx, port, pool.id, username)).status, 'the status of the user, directly').toBe(
        'CONFIRMED',
      );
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

test('studio.cognito-edit-user-attributes', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-attr');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-attr-pool`);
  const username = await seeded.user(pool.id, `${p}-attr`, {
    email: 'a@example.com',
    email_verified: 'true',
    name: 'A',
    nickname: 'n',
  });
  const valueOf = (dialog: Locator, name: string) => dialog.getByLabel(`Value of ${name}`, { exact: true });

  await lines.line(
    '"Edit attributes" → a row for each of the three and for `email_verified`; `sub` is listed and cannot be changed',
    async () => {
      const direct = await heldUser(ctx, port, pool.id, username);
      const sub = direct.attributes.sub;
      if (sub === undefined) throw new Error('the emulator reports no sub for the user');
      await openUser(page, pool.id, username);
      const dialog = await openEditAttributes(page, username);
      const editor = editorOf(dialog);
      await expect(editor.rows, 'four rows').toHaveCount(4);
      const names: string[] = [];
      for (let row = 1; row <= 4; row++) {
        names.push(((await shownTexts(editor.control(row, 1)))[0] ?? '').replace(/\s+/g, ' ').trim());
      }
      expect(names.sort(), 'the attributes the rows name').toEqual(['email', 'email_verified', 'name', 'nickname']);
      for (const name of ['email', 'name', 'nickname']) {
        await expect(valueOf(dialog, name), `the value of ${name} can be changed`).toHaveCount(1);
      }
      // A Boolean attribute's value is a select, which its label names more than once (its trigger and its list).
      await expect(
        selectOf(field(dialog, 'Value of email_verified')),
        'the value of email_verified can be changed',
      ).toBeVisible();
      await expect(
        dialog.getByRole('heading', { name: 'Attributes that cannot be changed', exact: true }),
        'the dialog lists what cannot be changed',
      ).toBeVisible();
      await expectShown(pairValue(dialog, 'sub'), [sub], 'sub is listed with its value');
      await expect(valueOf(dialog, 'sub'), 'sub has no value to change').toHaveCount(0);
    },
  );

  await lines.line(
    'Change `name` to `B`, remove `nickname`, add `family_name` = `C`, save → the dialog closes, "Attributes of `<p>-attr` saved." is shown and the page shows the attributes so',
    async () => {
      await openUser(page, pool.id, username);
      const dialog = await openEditAttributes(page, username);
      const editor = editorOf(dialog);
      await valueOf(dialog, 'name').fill('B', ACTION);
      await dialog.getByRole('button', { name: 'Remove attribute nickname', exact: true }).click(ACTION);
      await expect(editor.rows, 'three rows after the removal').toHaveCount(3);
      await editor.add('Add attribute').click(ACTION);
      await expect(editor.rows, 'four rows after the addition').toHaveCount(4);
      await chooseOption(editor.control(4, 1), 'family_name');
      await valueOf(dialog, 'family_name').fill('C', ACTION);
      await dialog.getByRole('button', { name: SAVE, exact: true }).click(ACTION);
      await expect(dialogOf(page), 'the dialog closes').toHaveCount(0, { timeout: 20_000 });
      await expectFlash(page, 'success', attributesSaved(username));
      await expect
        .poll(
          async () => {
            const shown = await shownAttributes(page);
            return {
              name: shown.name,
              family_name: shown.family_name,
              email: shown.email,
              nickname: 'nickname' in shown,
            };
          },
          { message: 'the attributes on the page', timeout: 15_000 },
        )
        .toEqual({ name: 'B', family_name: 'C', email: 'a@example.com', nickname: false });
    },
  );

  await lines.line(
    'The emulator reports `name` = `B`, `family_name` = `C`, no `nickname`, and the email as it was',
    async () => {
      const held = (await heldUser(ctx, port, pool.id, username)).attributes;
      expect(
        {
          name: held.name,
          family_name: held.family_name,
          nickname: 'nickname' in held,
          email: held.email,
          email_verified: held.email_verified,
        },
        'the attributes of the user, directly',
      ).toEqual({ name: 'B', family_name: 'C', nickname: false, email: 'a@example.com', email_verified: 'true' });
    },
  );

  await lines.line(
    "\"Edit attributes\", change `name` to a text of 2,049 characters, save → the dialog stays open with `AdminUpdateUserAttributes` and the emulator's reason; the emulator still reports `name` = `B`",
    async () => {
      const long = 'x'.repeat(2049);
      const before = (await heldUser(ctx, port, pool.id, username)).attributes.name;
      const refusal = await refusalDirect(ctx, port, 'AdminUpdateUserAttributes', {
        UserPoolId: pool.id,
        Username: username,
        UserAttributes: [{ Name: 'name', Value: long }],
      });
      await openUser(page, pool.id, username);
      const dialog = await openEditAttributes(page, username);
      await valueOf(dialog, 'name').fill(long, ACTION);
      await answered(page, 'AdminUpdateUserAttributes', () =>
        dialog.getByRole('button', { name: SAVE, exact: true }).click(ACTION),
      );
      await expectAlert(dialog, failed('AdminUpdateUserAttributes'), codeAndMessage(refusal));
      await expect(dialog, 'the dialog stays open').toBeVisible();
      expect(before, 'the name before the refused save, directly').toBe('B');
      expect((await heldUser(ctx, port, pool.id, username)).attributes.name, 'the name of the user, directly').toBe(
        'B',
      );
    },
  );

  await finish(lines, seeded);
});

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
    'On Users select `<p>-go`, "Delete", type `delete`, delete → "User `<p>-go` deleted." is shown, the list shows `<p>-stay` and not `<p>-go`, and the emulator reports no user `<p>-go` and the user `<p>-stay`',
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
        await eventually(5_000, () => userDirect(ctx, port, pool.id, go), (held) => held === null),
        'the user that was deleted, directly',
      ).toBeNull();
      expect(
        (await usersDirect(ctx, port, pool.id)).map((user) => user.username),
        'the users of the pool, directly',
      ).toEqual([stay]);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-delete-user-from-its-page', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-uleave');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.emailPool(`${p}-uleave-pool`);
  const username = await seeded.user(pool.id, `${p}-leave@example.com`);

  await lines.line(
    'On the user\'s page "Delete", type `delete`, delete → the pool\'s Users opens with the result naming the user\'s username, shows "No users", and the emulator reports no user in the pool',
    async () => {
      expect(username, 'the username the emulator gave is not the email').not.toBe(`${p}-leave@example.com`);
      await openUser(page, pool.id, username);
      await screen(page).button(DELETE).click(ACTION);
      await expectShown(dialogHeader(page), [deleteUserHeading(username)], 'the dialog names the user');
      await answered(page, 'AdminDeleteUser', () => confirmWith(page, 'delete', DELETE));
      await expect(page, "the pool's Users opens").toHaveURL(addressOf(usersPath(pool.id)), { timeout: 15_000 });
      await expectHeading(page, USERS);
      await expectFlash(page, 'success', userDeleted(username));
      await expectEmpty(listOf(page).table, NO_USERS);
      expect(
        await eventually(5_000, () => usersDirect(ctx, port, pool.id), (held) => held.length === 0),
        'the users of the pool, directly',
      ).toEqual([]);
    },
  );

  await finish(lines, seeded);
});
