// What the pool's, the user's and the client's screens say of one the emulator does not hold, and the entries of
// Cognito in the area's navigation, in the built app in front of a real engine and emulator (test-criteria.md,
// issue 134; the entries by issue 650's rule).
//
// `studio.cognito-missing-pool-user-and-client-are-not-found`,
// `studio.cognito-entries-lead-to-a-screen-or-no-screen-yet`.
//
// Each check names its pools with its own prefix `<p>` and deletes every pool under it when it ends
// (`CognitoSeeded`). The entries are the requirement's table, held in `services/cognito/cognito.ts`
// (`ENTRY_GROUPS`); the navigation is read with the readers of `support/aws-entries.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import {
  expectOneCurrent,
  navigationLink,
  navigationTree,
  openEverySection,
  shownInStatement,
  statement,
} from './support/aws-entries';
import { ACTION, addressOf, breadcrumbs, heading, providersSection } from './support/frame';
import { SERVICES_ON_DISK } from './support/home';
import { Lines } from './support/lines';
import { action, goTo, nothingChanged } from './support/no-screen-part';
import { checkPrefix } from './support/service-screens';
import {
  CLIENT_NOT_FOUND,
  clientDirect,
  clientPath,
  CLIENTS,
  clientsPath,
  COGNITO_PATH,
  CognitoSeeded,
  CREATE_CLIENT,
  CREATE_USER,
  CREATE_USER_POOL,
  CREATE_USER_POOL_PATH,
  createClientPath,
  createUserPath,
  EDIT_CLIENT,
  EDIT_USER_POOL,
  editClientPath,
  editUserPoolPath,
  ENTRY_GROUPS,
  expectHeading,
  finish,
  idpOk,
  listOf,
  NAVIGATION_HEADER,
  open,
  POOL_NOT_FOUND,
  poolDirect,
  screen,
  SERVICE_LABEL,
  USER_NOT_FOUND,
  USER_POOLS,
  USER_POOLS_PATH,
  userDirect,
  userPath,
  userPathWithoutName,
  userPoolPath,
  USERS,
  usersPath,
} from './services/cognito/cognito';

/** Opens `path` and waits until the page says `words` in the place of its content, with no list and no form. */
async function expectStateAt(page: Page, path: string, words: string): Promise<void> {
  await page.goto(path);
  const s = screen(page);
  await expect(s.state(words), `"${words}" at ${path}`).toBeVisible({ timeout: 15_000 });
  await expect(listOf(page).table, `no list at ${path}`).toHaveCount(0);
  await expect(s.main.getByRole('textbox'), `no form at ${path}`).toHaveCount(0);
}

test('studio.cognito-missing-pool-user-and-client-are-not-found', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-miss');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-miss`);
  const gone = await seeded.pool(`${p}-miss-gone`);
  await seeded.deletePool(gone.id);
  // A client id the plain pool does not hold: that of a client made in it and deleted again.
  const goneClient = await seeded.client(pool.id, `${p}-miss-client`);
  await idpOk(ctx, port, 'DeleteUserPoolClient', { UserPoolId: pool.id, ClientId: goneClient.id });
  const nobody = `${p}-nobody`;

  await lines.line(
    'Open the page, the edit form, Users, Create user, User pool clients and Create user pool client of the gone id → each says "User pool not found" and shows no list and no form',
    async () => {
      expect(await poolDirect(ctx, port, gone.id), 'the pool of the gone id, directly').toBeNull();
      for (const path of [
        userPoolPath(gone.id),
        editUserPoolPath(gone.id),
        usersPath(gone.id),
        createUserPath(gone.id),
        clientsPath(gone.id),
        createClientPath(gone.id),
      ]) {
        await expectStateAt(page, path, POOL_NOT_FOUND);
      }
    },
  );

  await lines.line('Open the page of the pool id `not-an-id` → "User pool not found"', async () => {
    await expectStateAt(page, userPoolPath('not-an-id'), POOL_NOT_FOUND);
  });

  await lines.line(
    'In the plain pool open a user\'s page with a username it does not hold, and with no username → "User not found", with the pool\'s id in the crumbs',
    async () => {
      expect(await userDirect(ctx, port, pool.id, nobody), 'the user of that username, directly').toBeNull();
      for (const path of [userPath(pool.id, nobody), userPathWithoutName(pool.id)]) {
        await expectStateAt(page, path, USER_NOT_FOUND);
        expect(await breadcrumbs(page), `the crumbs at ${path}`).toContain(pool.id);
      }
    },
  );

  await lines.line(
    'In the plain pool open the page and the edit form of a client id it does not hold → "User pool client not found"; of that client id under the gone id → "User pool not found"',
    async () => {
      expect(await clientDirect(ctx, port, pool.id, goneClient.id), 'the client of that id, directly').toBeNull();
      for (const path of [clientPath(pool.id, goneClient.id), editClientPath(pool.id, goneClient.id)]) {
        await expectStateAt(page, path, CLIENT_NOT_FOUND);
      }
      for (const path of [clientPath(gone.id, goneClient.id), editClientPath(gone.id, goneClient.id)]) {
        await expectStateAt(page, path, POOL_NOT_FOUND);
      }
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-entries-lead-to-a-screen-or-no-screen-yet', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-nav');
  const seeded = new CognitoSeeded(ctx, port, p);
  const entries = ENTRY_GROUPS.flatMap((group) => group.entries);
  const subServices = ENTRY_GROUPS.flatMap((group) => (group.subService === undefined ? [] : [group.subService]));
  const pair = (text: string, href: string) => `${text} → ${href}`;
  /**
   * The navigation as shown, every section open: its header and, by group, the links of its entries as pairs of
   * label and path in the order shown, and the link of its sub-service when it has one.
   */
  const navigation = async () => {
    await openEverySection(page);
    const tree = await navigationTree(page);
    const groupNames = ENTRY_GROUPS.map((group) => group.name);
    const inGroup = (name: string) => tree.links.filter((link) => link.sections[0] === name);
    const isSubService = (href: string) => subServices.some((sub) => sub.path === href);
    return {
      header: tree.header,
      groups: tree.sections.filter((section) => section.outermost).map((section) => section.title),
      entries: Object.fromEntries(
        groupNames.map((name) => [
          name,
          inGroup(name)
            .filter((link) => !isSubService(link.href))
            .map((link) => pair(link.text, link.href)),
        ]),
      ),
      subServices: Object.fromEntries(
        groupNames.map((name) => [
          name,
          inGroup(name)
            .filter((link) => isSubService(link.href))
            .map((link) => pair(link.text, link.href)),
        ]),
      ),
      outside: tree.links.filter((link) => !groupNames.includes(link.sections[0] ?? '')).map((link) => link.href),
      notDrawn: tree.links.filter((link) => !link.shown).map((link) => link.href),
    };
  };
  const wantedNavigation = {
    header: NAVIGATION_HEADER,
    groups: ENTRY_GROUPS.map((group) => group.name),
    entries: Object.fromEntries(
      ENTRY_GROUPS.map((group) => [group.name, group.entries.map((entry) => pair(entry.label, entry.path))]),
    ),
    subServices: Object.fromEntries(
      ENTRY_GROUPS.map((group) => [
        group.name,
        group.subService === undefined ? [] : [pair(group.subService.name, group.subService.path)],
      ]),
    ),
    outside: [],
    notDrawn: [],
  };
  const expectNavigation = (what: string) => expect.poll(navigation, { message: what, ...ACTION }).toEqual(wantedNavigation);

  await lines.line(
    'Each entry of that table is in the navigation under its label and leads to its path, in the table\'s order within its group, the groups named "Cognito Identity Provider" and "Cognito Identity", the sub-service\'s link with its group, and the navigation holds no other link below the service\'s header',
    async () => {
      expect(
        ENTRY_GROUPS.map((group) => group.name),
        'the groups of the table',
      ).toEqual(['Cognito Identity Provider', 'Cognito Identity']);
      await open(page, USER_POOLS_PATH, USER_POOLS);
      await expectNavigation(
        "the navigation's links are the table's entries in its order and the sub-service's link, by group, and no other",
      );
    },
  );

  await lines.line(
    '"User pools" leads to its screen, named by its title; `/aws/cognito` opens the same screen',
    async () => {
      const elsewhere = entries.find((entry) => !entry.screen);
      if (elsewhere === undefined) throw new Error('the table holds no entry without a screen to start from');
      await page.goto(elsewhere.path);
      await expect(heading(page, elsewhere.label), `the page titled "${elsewhere.label}"`).toBeVisible();
      await openEverySection(page);
      await navigationLink(page, USER_POOLS_PATH).click(ACTION);
      await expect(page, 'the address of "User pools"').toHaveURL(addressOf(USER_POOLS_PATH));
      await expectHeading(page, USER_POOLS);
      await expectOneCurrent(page, USER_POOLS);
      // The screen itself, not the area's page for an entry without one.
      await expect(nothingChanged(page), 'the sentence of a page without a screen at User pools').toHaveCount(0);
      await expect(listOf(page).table, 'the list of User pools').toHaveCount(1);

      await page.goto(COGNITO_PATH);
      await expectHeading(page, USER_POOLS);
      await expectOneCurrent(page, USER_POOLS);
      await expect(nothingChanged(page), `the sentence of a page without a screen at ${COGNITO_PATH}`).toHaveCount(0);
      await expect(listOf(page).table, `the list of User pools at ${COGNITO_PATH}`).toHaveCount(1);
    },
  );

  await lines.line(
    'Every other entry of that table leads to the area\'s page for an entry without a screen: titled by the entry\'s label, the service\'s navigation kept with that entry current, and not the area\'s "Page not found"; the page of "Users" says they are shown in a user pool\'s Users page of User pools, the page of "User pool clients" in a user pool\'s User pool clients page; `/aws/cognito/identity` is the sub-service\'s page',
    async () => {
      await open(page, USER_POOLS_PATH, USER_POOLS);
      for (const entry of entries.filter((each) => !each.screen)) {
        await openEverySection(page);
        await navigationLink(page, entry.path).click(ACTION);
        await expect(page, `the address of "${entry.label}"`).toHaveURL(addressOf(entry.path));
        await expect(heading(page, entry.label), `the page titled "${entry.label}"`).toBeVisible();
        await expect(
          nothingChanged(page),
          `the sentence of the area's page for an entry without a screen at ${entry.path}`,
        ).toBeVisible();
        await expectOneCurrent(page, entry.label);
        await expectNavigation(`the service's navigation on the page of "${entry.label}"`);
        await expect(heading(page, 'Page not found'), `"Page not found" at ${entry.path}`).toHaveCount(0);
        if (entry.shownPlace !== undefined) {
          await expect(
            statement(page, shownInStatement(entry.shownPlace)),
            `the page of "${entry.label}" says where they are shown`,
          ).toBeVisible();
          await expect(action(page, goTo(USER_POOLS)), 'its action leads to User pools').toHaveAttribute(
            'href',
            USER_POOLS_PATH,
          );
        }
      }
      expect(
        entries.filter((entry) => entry.shownPlace !== undefined).map((entry) => entry.label).sort(),
        'the entries whose page says where they are shown',
      ).toEqual([CLIENTS, USERS].sort());

      for (const sub of subServices) {
        await openEverySection(page);
        await navigationLink(page, sub.path).click(ACTION);
        await expect(page, `the address of "${sub.name}"`).toHaveURL(addressOf(sub.path));
        await expect(heading(page, sub.name), `the page titled "${sub.name}"`).toBeVisible();
        await expectOneCurrent(page, sub.name);
        await expectNavigation(`the service's navigation on the page of "${sub.name}"`);
        await expect(heading(page, 'Page not found'), `"Page not found" at ${sub.path}`).toHaveCount(0);
      }
      expect(
        subServices.map((sub) => sub.path),
        "the sub-service's path",
      ).toEqual([`${COGNITO_PATH}/identity`]);
    },
  );

  await lines.line(
    'Create user pool, a pool\'s page, Edit user pool, Users, Create user, a user\'s page, User pool clients, Create user pool client, a client\'s page and Edit user pool client keep "User pools" current in the navigation',
    async () => {
      const pool = await seeded.pool(`${p}-nav`);
      const username = await seeded.user(pool.id, `${p}-nav-user`);
      const client = await seeded.client(pool.id, `${p}-nav-client`);
      for (const [path, title] of [
        [CREATE_USER_POOL_PATH, CREATE_USER_POOL],
        [userPoolPath(pool.id), pool.name],
        [editUserPoolPath(pool.id), EDIT_USER_POOL],
        [usersPath(pool.id), USERS],
        [createUserPath(pool.id), CREATE_USER],
        [userPath(pool.id, username), username],
        [clientsPath(pool.id), CLIENTS],
        [createClientPath(pool.id), CREATE_CLIENT],
        [clientPath(pool.id, client.id), client.name],
        [editClientPath(pool.id, client.id), EDIT_CLIENT],
      ] as const) {
        await open(page, path, title);
        await expectNavigation(`the service's navigation on "${title}"`);
        await expectOneCurrent(page, USER_POOLS);
      }
    },
  );

  await lines.line(
    'Home lists the service by its label "Amazon Cognito Identity Provider" as one with a screen',
    async () => {
      expect(
        SERVICES_ON_DISK.filter((service) => service.label === SERVICE_LABEL).map((service) => service.hasScreen),
        'the service of that label in the checkout has a screen',
      ).toEqual([true]);
      await page.goto('/');
      await expect(
        providersSection(page).getByRole('link', { name: SERVICE_LABEL, exact: true }),
        'Home links the service by its label',
      ).toHaveAttribute('href', COGNITO_PATH);
      // The index of the area groups the services by whether they have a screen: the group's name holds how many do.
      const withScreen = `With a Studio screen (${String(SERVICES_ON_DISK.filter((service) => service.hasScreen).length)})`;
      await page.goto('/aws');
      const group = page.getByRole('region', { name: withScreen, exact: true });
      await expect(group, `the group named "${withScreen}"`).toHaveCount(1);
      await expect(
        group.getByRole('link', { name: SERVICE_LABEL, exact: true }),
        'the group of services with a screen links the service by its label',
      ).toHaveAttribute('href', COGNITO_PATH);
    },
  );

  await finish(lines, seeded);
});
