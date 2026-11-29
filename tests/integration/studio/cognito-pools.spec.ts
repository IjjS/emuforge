// User pools made outside in the list (S1), the list's pages, and a pool's page (S3) with the ways on to its users
// and its clients, in the built app in front of a real engine and emulator (test-criteria.md, issue 134).
//
// `studio.cognito-pools-made-outside-are-listed`, `studio.cognito-pool-list-pages`,
// `studio.cognito-pool-page-shows-its-settings`.
//
// Each check names its pools with its own prefix `<p>` and deletes every pool under it when it ends
// (`CognitoSeeded`). S1 has no filter, so a row is found by its pool's id through the pages (`openPoolRow`). What
// the emulator holds is read directly. Words, direct calls and readers: `services/cognito/cognito.ts`.

import { expect, startStack, test } from './support';
import { ACTION, addressOf, breadcrumbs } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix, drawnText, SPACE_ESCAPE } from './support/service-screens';
import {
  CLIENTS,
  clientsPath,
  CognitoSeeded,
  dateCell,
  expectEmpty,
  expectHeading,
  expectPairValues,
  expectRows,
  finish,
  heldPool,
  listOf,
  NO_CLIENTS,
  NO_USERS,
  open,
  openPool,
  openPoolRow,
  passwordPolicy,
  poolsDirect,
  rowsIn,
  screen,
  tableTitled,
  USER_POOLS,
  USER_POOLS_PATH,
  userPoolPath,
  USERS,
  usersPath,
} from './services/cognito/cognito';

/** White space folded, as a table's cell is read. */
function folded(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

test('studio.cognito-pools-made-outside-are-listed', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-ls');
  const seeded = new CognitoSeeded(ctx, port, p);
  const sameA = await seeded.pool(`${p}-ls same`);
  const sameB = await seeded.pool(`${p}-ls same`);
  const two = await seeded.pool(`${p}-ls  two`);
  // What the area draws for a name whose white space a browser would fold: the name, then its exact identity in
  // brackets, each space that stands next to another written as its escape (issue 664).
  const twoDrawn = `${p}-ls  two (${p}-ls${SPACE_ESCAPE}${SPACE_ESCAPE}two)`;

  await lines.line(
    'Open User pools → each of the three has a row with its name, its id and its creation time as the emulator reports them; the two rows of `<p>-ls same` differ by their ids; the name with two spaces is shown with both',
    async () => {
      expect(sameA.id, 'the two pools of one name have two ids').not.toBe(sameB.id);
      const listed = await poolsDirect(ctx, port);
      for (const pool of [sameA, sameB, two]) {
        const direct = listed.find((row) => row.Id === pool.id);
        if (direct === undefined) throw new Error(`the emulator lists no pool ${pool.id}`);
        const found = await openPoolRow(page, pool.id);
        expect(found.row, `the row of the pool ${pool.id}`).toEqual({
          name: folded(pool.id === two.id ? twoDrawn : direct.Name),
          id: direct.Id,
          created: dateCell(direct.CreationDate),
        });
      }
      const found = await openPoolRow(page, two.id);
      expect(
        await drawnText(rowsIn(listOf(page).table).nth(found.at).getByRole('link')),
        'the name with two spaces, as its row draws it',
      ).toBe(twoDrawn);
    },
  );

  await lines.line(
    "Follow the name in the row of one id of `<p>-ls same` → that pool's page opens at the address of that id and shows that id",
    async () => {
      const found = await openPoolRow(page, sameB.id);
      await rowsIn(listOf(page).table).nth(found.at).getByRole('link').click(ACTION);
      await expect(page, "the address of that pool's page").toHaveURL(addressOf(userPoolPath(sameB.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, sameB.name);
      await expectPairValues(screen(page).main, { 'User pool ID': sameB.id });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-pool-list-pages', async ({ ctx, page }) => {
  // Every row of a page is the check's: an emulator of its own.
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-pg');
  const seeded = new CognitoSeeded(ctx, port, p);
  const made: string[] = [];
  for (let n = 0; n < 26; n++) made.push((await seeded.pool(`${p}-pg-${String(n).padStart(2, '0')}`)).id);

  await lines.line(
    'Open User pools → the first page shows 25 of them, in the order of their ids as the emulator lists them; the next page shows the one left; going back shows the first 25 again',
    async () => {
      const ids = (await poolsDirect(ctx, port)).map((row) => row.Id);
      expect([...ids].sort(), 'the pools of the emulator are the 26 the check made').toEqual([...made].sort());
      const first = ids.slice(0, 25);
      const s = listOf(page);
      const shownIds = (row: Record<string, string>) => row['User pool ID'];

      await open(page, USER_POOLS_PATH, USER_POOLS);
      await expectRows(s.table, shownIds, first, 'the first page: 25 pools in the order of the emulator');
      await s.next.click(ACTION);
      await expectRows(s.table, shownIds, ids.slice(25), 'the next page: the one pool left');
      await s.previous.click(ACTION);
      await expectRows(s.table, shownIds, first, 'back on the first page: the first 25 again');
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-pool-page-shows-its-settings', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-page');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-page`, {
    UsernameAttributes: ['email'],
    UsernameConfiguration: { CaseSensitive: false },
    Policies: passwordPolicy({ MinimumLength: 12, RequireSymbols: false }),
    DeletionProtection: 'ACTIVE',
    UserPoolTier: 'PLUS',
    UserPoolTags: { team: 'core' },
  });

  await lines.line(
    'Open its page → it is titled `<p>-page` and shows its id and its ARN as the emulator reports them, sign-in "Email", that usernames are not case sensitive, the minimum length 12, symbols not required, deletion protection "On", MFA "Off", the tier "Plus" and the tag',
    async () => {
      const direct = await heldPool(ctx, port, pool.id);
      await openPool(page, pool);
      const main = screen(page).main;
      await expectPairValues(main, {
        'User pool ID': direct.Id,
        ARN: direct.Arn,
        'Users sign in with': 'Email',
        Usernames: 'Not case sensitive',
        'Minimum length': '12',
        Symbols: 'Not required',
        'Deletion protection': 'On',
        'Multi-factor authentication': 'Off',
        Tier: 'Plus',
      });
      await expectRows(
        tableTitled(main, 'Tags'),
        (row) => ({ key: row.Key, value: row.Value }),
        [{ key: 'team', value: 'core' }],
        'the tags of the pool',
      );
    },
  );

  await lines.line(
    'Follow "Users", go back, follow "User pool clients" → each opens that pool\'s list, empty ("No users", "No user pool clients"), with the pool\'s id in its crumbs',
    async () => {
      const s = screen(page);
      await openPool(page, pool);

      await s.link(USERS).click(ACTION);
      await expect(page, "the address of the pool's Users").toHaveURL(addressOf(usersPath(pool.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, USERS);
      await expectEmpty(listOf(page).table, NO_USERS);
      expect(await breadcrumbs(page), "the crumbs of the pool's Users").toContain(pool.id);

      await page.goBack();
      await expectHeading(page, pool.name);

      await s.link(CLIENTS).click(ACTION);
      await expect(page, "the address of the pool's User pool clients").toHaveURL(addressOf(clientsPath(pool.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, CLIENTS);
      await expectEmpty(listOf(page).table, NO_CLIENTS);
      expect(await breadcrumbs(page), "the crumbs of the pool's User pool clients").toContain(pool.id);
    },
  );

  await finish(lines, seeded);
});
