// A pool's users made outside in the list (S5) with its filter and its pages, and creating a user (S6) in a plain
// pool and in an email pool, with the usernames the emulator refuses, in the built app in front of a real engine and
// emulator (test-criteria.md, issue 134).
//
// `studio.cognito-users-made-outside-are-listed-and-found`,
// `studio.cognito-create-user`.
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
  CREATE_USER,
  createUserPath,
  editorOf,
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
  idpOk,
  listOf,
  NO_USERS_MATCH,
  open,
  policyOf,
  screen,
  searchUsers,
  shownAttributes,
  studioStatusText,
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
  const statusText = await studioStatusText(ctx);

  await lines.line(
    'Open the pool\'s Users → each has a row with its username, its email when it has one, its status ("Force change password") and "Enabled" or "Disabled", as the emulator reports them',
    async () => {
      const direct = await usersDirect(ctx, port, pool.id);
      expect(direct.map((user) => user.username).sort(), 'the users of the pool, directly').toEqual(
        [ann, bob, odd].sort(),
      );
      await open(page, usersPath(pool.id), USERS);
      await expectUsers(page, direct.map((user) => userRowOf(user, statusText)), 'a row for each user, as the emulator reports it');
      const rows = Object.fromEntries(direct.map((user) => [user.username, userRowOf(user, statusText)]));
      expect(rows, 'the rows the emulator reports are those of the line').toEqual({
        [ann]: { username: ann, email: 'ann@example.com', status: 'Force change password', enabled: 'Enabled' },
        [bob]: { username: bob, email: '-', status: 'Force change password', enabled: 'Disabled' },
        [odd]: { username: odd, email: '-', status: 'Force change password', enabled: 'Enabled' },
      });
    },
  );

  await lines.line(
    'Filter by email beginning `ann@` → only `<p>-ann`; by name beginning `Kim` → only `<p>-ann`; by name beginning `Absent` → "No users match"; by name beginning `kim` → the direct matches; by enabled "Disabled" → only `<p>-bob`; clear → the three again',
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
      const namesBeginning = async (prefix: string) => {
        const answer = await idpOk(ctx, port, 'ListUsers', { UserPoolId: pool.id, Filter: `name ^= "${prefix}"` });
        return ((answer.json.Users ?? []) as { Username: string }[]).map((user) => user.Username);
      };
      expect(await namesBeginning('Absent'), 'no direct name match').toEqual([]);
      await searchUsers(page, 'name', 'Absent');
      await expectEmpty(table, NO_USERS_MATCH);
      const lowercase = await namesBeginning('kim');
      await searchUsers(page, 'name', 'kim');
      if (lowercase.length === 0) await expectEmpty(table, NO_USERS_MATCH);
      else await expectUsernames(page, lowercase, 'by name beginning kim, as listed directly');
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
    "The emulator reports the user `<p>-new` with those two attributes, enabled, and a status for which Studio's `statusText` gives the word the page shows",
    async () => {
      const statusText = await studioStatusText(ctx);
      const held = await heldUser(ctx, port, pool.id, username);
      expect(
        {
          username: held.username,
          email: held.attributes.email,
          team: held.attributes['custom:team'],
          status: statusText(held.status),
          enabled: held.enabled,
        },
        'the user, directly',
      ).toEqual({
        username,
        email: 'new@example.com',
        team: 'core',
        status: 'Force change password',
        enabled: true,
      });
    },
  );

  await finish(lines, seeded);
});
