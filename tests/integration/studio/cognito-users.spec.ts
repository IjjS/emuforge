// A pool's users made outside in the list (S5) with its filter and its pages, and creating a user (S6) in a plain
// pool and in an email pool, with the usernames the emulator refuses, in the built app in front of a real engine and
// emulator (test-criteria.md, issue 134).
//
// `studio.cognito-users-made-outside-are-listed-and-found`, `studio.cognito-user-list-pages`,
// `studio.cognito-create-user`, `studio.cognito-create-user-in-an-email-pool`,
// `studio.cognito-create-existing-user-is-refused`.
//
// Each check names its pools with its own prefix `<p>` and deletes every pool under it, with its users, when it ends
// (`CognitoSeeded`). What the emulator holds is read directly. Words, direct calls and readers:
// `services/cognito/cognito.ts`.

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  chooseOption,
  clearUserSearch,
  CognitoSeeded,
  constraintOf,
  countSent,
  CREATE_USER,
  createUserPath,
  type DirectPool,
  editorOf,
  errorOf,
  expectEmpty,
  expectFlash,
  expectHeading,
  expectPairValues,
  expectShown,
  expectUsernames,
  expectUsers,
  finish,
  heldPool,
  heldUser,
  listOf,
  NO_USERS_MATCH,
  open,
  policySentence,
  refusalDirect,
  screen,
  searchUsers,
  shownAttributes,
  statusText,
  USERNAME_EXISTS,
  userCreated,
  userPath,
  userRowOf,
  USERS,
  usersDirect,
  usersPath,
} from './services/cognito/cognito';

const USERNAME = 'Username';
const EMAIL_ADDRESS = 'Email address';
const TEMPORARY_PASSWORD = 'Temporary password';

/** The sentence a password field shows for the policy the emulator reports for `pool`. */
function policyOf(pool: DirectPool): string {
  const policy = pool.Policies?.PasswordPolicy ?? {};
  const kinds = [
    policy.RequireUppercase ? 'upper case letters' : null,
    policy.RequireLowercase ? 'lower case letters' : null,
    policy.RequireNumbers ? 'numbers' : null,
    policy.RequireSymbols ? 'symbols' : null,
  ].filter((kind): kind is string => kind !== null);
  if (policy.MinimumLength === undefined) throw new Error('the emulator reports no minimum length for the pool');
  return policySentence(policy.MinimumLength, kinds);
}

test('studio.cognito-users-made-outside-are-listed-and-found', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-users');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-users`);
  const ann = await seeded.user(pool.id, `${p}-ann`, { email: 'ann@example.com', name: 'Kim Min' });
  const bob = await seeded.user(pool.id, `${p}-bob`);
  await seeded.disable(pool.id, bob);
  const odd = await seeded.user(pool.id, `${p}-a/b?c#d%e`);

  await lines.line(
    'Open the pool\'s Users → each has a row with its username, its email when it has one, its status ("Force change password") and "Enabled" or "Disabled", as the emulator reports them',
    async () => {
      const direct = await usersDirect(ctx, port, pool.id);
      expect(direct.map((user) => user.username).sort(), 'the users of the pool, directly').toEqual(
        [ann, bob, odd].sort(),
      );
      await open(page, usersPath(pool.id), USERS);
      await expectUsers(page, direct.map(userRowOf), 'a row for each user, as the emulator reports it');
      const rows = Object.fromEntries(direct.map((user) => [user.username, userRowOf(user)]));
      expect(rows, 'the rows the emulator reports are those of the line').toEqual({
        [ann]: { username: ann, email: 'ann@example.com', status: 'Force change password', enabled: 'Enabled' },
        [bob]: { username: bob, email: '-', status: 'Force change password', enabled: 'Disabled' },
        [odd]: { username: odd, email: '-', status: 'Force change password', enabled: 'Enabled' },
      });
    },
  );

  await lines.line(
    'Filter by email beginning `ann@` → only `<p>-ann`; by name beginning `Kim` → only `<p>-ann`; by name beginning `kim` → "No users match"; by enabled "Disabled" → only `<p>-bob`; clear → the three again',
    async () => {
      const table = listOf(page).table;
      const direct = await usersDirect(ctx, port, pool.id);
      await open(page, usersPath(pool.id), USERS);
      await expectUsernames(
        page,
        direct.map((user) => user.username),
        'the three before a filter',
      );
      await searchUsers(page, 'email', 'ann@');
      await expectUsernames(page, [ann], 'by email beginning ann@');
      await searchUsers(page, 'name', 'Kim');
      await expectUsernames(page, [ann], 'by name beginning Kim');
      await searchUsers(page, 'name', 'kim');
      await expectEmpty(table, NO_USERS_MATCH);
      await searchUsers(page, 'enabled', 'Disabled');
      await expectUsernames(page, [bob], 'by enabled "Disabled"');
      await clearUserSearch(page);
      await expectUsernames(
        page,
        direct.map((user) => user.username),
        'the three again after the filter is cleared',
      );
    },
  );

  await lines.line(
    'Follow `<p>-a/b?c#d%e` → its page opens, titled by that username, and shows the status and `sub` the emulator reports for it; reloaded at that address it shows the same user',
    async () => {
      const direct = await heldUser(ctx, port, pool.id, odd);
      const sub = direct.attributes.sub;
      if (sub === undefined) throw new Error('the emulator reports no sub for the user');
      const want = { Username: odd, Status: statusText(direct.status), Sub: sub };
      await open(page, usersPath(pool.id), USERS);
      await listOf(page).link(odd).click(ACTION);
      await expect(page, "the address of the user's page").toHaveURL(addressOf(userPath(pool.id, odd)), {
        timeout: 15_000,
      });
      await expectHeading(page, odd);
      await expectPairValues(screen(page).main, want);
      await page.reload();
      await expectHeading(page, odd);
      await expectPairValues(screen(page).main, want);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-user-list-pages', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-upg');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-upg`);
  const names: string[] = [];
  for (let n = 0; n < 26; n++) names.push(await seeded.user(pool.id, `${p}-u${String(n).padStart(2, '0')}`));

  await lines.line(
    'Open its Users → the first page shows `<p>-u00` to `<p>-u24` in that order; the next page shows `<p>-u25` alone; going back shows the first 25 again',
    async () => {
      const s = listOf(page);
      await open(page, usersPath(pool.id), USERS);
      await expectUsernames(page, names.slice(0, 25), 'the first page: u00 to u24 in that order');
      await s.next.click(ACTION);
      await expectUsernames(page, names.slice(25), 'the next page: u25 alone');
      await s.previous.click(ACTION);
      await expectUsernames(page, names.slice(0, 25), 'back on the first page: the first 25 again');
    },
  );

  await lines.line(
    'Filter by username beginning `<p>-u2` → `<p>-u20` to `<p>-u25`, six rows on one page',
    async () => {
      const s = listOf(page);
      await open(page, usersPath(pool.id), USERS);
      await expectUsernames(page, names.slice(0, 25), 'the first page before the filter');
      await searchUsers(page, 'username', `${p}-u2`);
      await expectUsernames(page, names.slice(20), 'u20 to u25, six rows');
      await expect(s.next, 'one page: no next page').toBeDisabled();
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-create-user', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-cu');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-cu`, {
    Schema: [{ Name: 'team', AttributeDataType: 'String', Mutable: true }],
  });
  const username = `${p}-new`;

  await lines.line(
    'Open Create user from the pool\'s Users → the field is "Username" and the password policy the emulator reports for the pool is shown',
    async () => {
      const s = screen(page);
      await open(page, usersPath(pool.id), USERS);
      await listOf(page).linkButton(CREATE_USER).first().click(ACTION);
      await expect(page, 'the address of Create user').toHaveURL(addressOf(createUserPath(pool.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, CREATE_USER);
      await expect(s.input(USERNAME), 'the field "Username"').toBeVisible({ timeout: 15_000 });
      await expect(s.input(EMAIL_ADDRESS), 'no field "Email address"').toHaveCount(0);
      await expectShown(
        constraintOf(s.field(TEMPORARY_PASSWORD)),
        [policyOf(await heldPool(ctx, port, pool.id))],
        'the password policy of the pool',
      );
    },
  );

  await lines.line(
    'Enter the username `<p>-new`, no password, add the attribute `email` = `new@example.com` and `custom:team` = `core`, create → the user\'s page opens with "User `<p>-new` created." and shows the status "Force change password", "Enabled" and both attributes',
    async () => {
      const s = screen(page);
      const editor = editorOf(s.main);
      await open(page, createUserPath(pool.id), CREATE_USER);
      await s.input(USERNAME).fill(username, ACTION);
      await editor.add('Add attribute').click(ACTION);
      await chooseOption(editor.control(1, 1), 'email');
      await editor.input(1, 2).fill('new@example.com', ACTION);
      await editor.add('Add attribute').click(ACTION);
      await chooseOption(editor.control(2, 1), 'custom:team');
      await editor.input(2, 2).fill('core', ACTION);
      await answered(page, 'AdminCreateUser', () => s.button(CREATE_USER).click(ACTION));
      await expect(page, "the address of the user's page").toHaveURL(addressOf(userPath(pool.id, username)), {
        timeout: 15_000,
      });
      await expectHeading(page, username);
      await expectFlash(page, 'success', userCreated(username));
      await expectPairValues(s.main, { Status: 'Force change password', Enabled: 'Enabled' });
      await expect
        .poll(
          async () => {
            const shown = await shownAttributes(page);
            return { email: shown.email, team: shown['custom:team'] };
          },
          { message: 'both attributes on the page', timeout: 15_000 },
        )
        .toEqual({ email: 'new@example.com', team: 'core' });
    },
  );

  await lines.line(
    'The emulator reports the user `<p>-new` with those two attributes, `FORCE_CHANGE_PASSWORD`, enabled',
    async () => {
      const held = await heldUser(ctx, port, pool.id, username);
      expect(
        {
          username: held.username,
          email: held.attributes.email,
          team: held.attributes['custom:team'],
          status: held.status,
          enabled: held.enabled,
        },
        'the user, directly',
      ).toEqual({
        username,
        email: 'new@example.com',
        team: 'core',
        status: 'FORCE_CHANGE_PASSWORD',
        enabled: true,
      });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-create-user-in-an-email-pool', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-ce');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.emailPool(`${p}-ce`);
  const email = `${p}-e@example.com`;

  await lines.line(
    'Open Create user → the field is "Email address"; enter `<p>-e@example.com` and create → the user\'s page opens at the address of the username the emulator gave (an id, not the email), shows the email as an attribute, and that id equals the user\'s `sub`',
    async () => {
      const s = screen(page);
      await open(page, createUserPath(pool.id), CREATE_USER);
      await expect(s.input(EMAIL_ADDRESS), 'the field "Email address"').toBeVisible({ timeout: 15_000 });
      await expect(s.input(USERNAME), 'no field "Username"').toHaveCount(0);
      await s.input(EMAIL_ADDRESS).fill(email, ACTION);
      await answered(page, 'AdminCreateUser', () => s.button(CREATE_USER).click(ACTION));

      const users = await usersDirect(ctx, port, pool.id);
      expect(users.length, 'the users of the pool, directly').toBe(1);
      const made = users[0];
      if (made === undefined) throw new Error('the emulator reports no user in the pool');
      expect(made.username, 'the username the emulator gave is not the email').not.toBe(email);
      expect(made.username, "the username the emulator gave is the user's sub").toBe(made.attributes.sub);
      await expect(page, 'the address of the username the emulator gave').toHaveURL(
        addressOf(userPath(pool.id, made.username)),
        { timeout: 15_000 },
      );
      await expectHeading(page, made.username);
      await expectPairValues(s.main, { Username: made.username, Sub: made.username });
      await expect
        .poll(async () => (await shownAttributes(page)).email, {
          message: 'the email among the attributes',
          timeout: 15_000,
        })
        .toBe(email);
    },
  );

  await lines.line(
    'The emulator reports one user in the pool, with that username and the email `<p>-e@example.com`',
    async () => {
      const users = await usersDirect(ctx, port, pool.id);
      expect(
        users.map((user) => ({ isItsSub: user.username === user.attributes.sub, email: user.attributes.email })),
        'the users of the pool, directly',
      ).toEqual([{ isItsSub: true, email }]);
    },
  );

  await lines.line(
    "Back on Create user enter `not-an-email` and create → the field shows the emulator's reason, what was entered stays, and the emulator still reports one user",
    async () => {
      const s = screen(page);
      const before = (await usersDirect(ctx, port, pool.id)).map((user) => user.username);
      const refusal = await refusalDirect(ctx, port, 'AdminCreateUser', {
        UserPoolId: pool.id,
        Username: 'not-an-email',
        MessageAction: 'SUPPRESS',
      });
      await open(page, createUserPath(pool.id), CREATE_USER);
      await s.input(EMAIL_ADDRESS).fill('not-an-email', ACTION);
      await answered(page, 'AdminCreateUser', () => s.button(CREATE_USER).click(ACTION));
      await expectShown(errorOf(s.field(EMAIL_ADDRESS)), [refusal.message], "the field shows the emulator's reason");
      await expect(s.input(EMAIL_ADDRESS), 'what was entered stays').toHaveValue('not-an-email');
      await expect(page, 'the form stays').toHaveURL(addressOf(createUserPath(pool.id)));
      expect(before.length, 'one user before the refused create').toBe(1);
      expect(
        (await usersDirect(ctx, port, pool.id)).map((user) => user.username),
        'the users of the pool, directly',
      ).toEqual(before);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-create-existing-user-is-refused', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-taken');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-taken-pool`);
  const taken = await seeded.user(pool.id, `${p}-taken`);

  await lines.line(
    "On Create user enter `<p>-taken` and create → the username's field shows `AdminCreateUser`'s refusal that the user exists, the form stays with what was entered, and the emulator reports the user with the creation time it had",
    async () => {
      const s = screen(page);
      const before = await heldUser(ctx, port, pool.id, taken);
      const refusal = await refusalDirect(ctx, port, 'AdminCreateUser', {
        UserPoolId: pool.id,
        Username: taken,
        MessageAction: 'SUPPRESS',
      });
      expect(refusal.code, "the emulator's refusal of a username the pool holds").toBe('UsernameExistsException');
      await open(page, createUserPath(pool.id), CREATE_USER);
      const sent = countSent(page, 'AdminCreateUser');
      await s.input(USERNAME).fill(taken, ACTION);
      await answered(page, 'AdminCreateUser', () => s.button(CREATE_USER).click(ACTION));
      await expectShown(errorOf(s.field(USERNAME)), [USERNAME_EXISTS], "the username's field says the user exists");
      await expect(s.input(USERNAME), 'what was entered stays').toHaveValue(taken);
      await expect(page, 'the form stays').toHaveURL(addressOf(createUserPath(pool.id)));
      expect(sent(), 'the AdminCreateUser calls the form sent').toBe(1);
      const after = await heldUser(ctx, port, pool.id, taken);
      expect(after.created, 'the creation time of the user, directly').toBe(before.created);
      expect(
        (await usersDirect(ctx, port, pool.id)).map((user) => user.username),
        'the users of the pool, directly',
      ).toEqual([taken]);
    },
  );

  await finish(lines, seeded);
});
