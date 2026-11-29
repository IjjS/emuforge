// Creating a user pool (S2), editing one (S4) and deleting one from the list (S1) and from its page (S3), with the
// name the form refuses, the pool Studio does not edit and the delete the emulator refuses, in the built app in front
// of a real engine and emulator (test-criteria.md, issue 134).
//
// `studio.cognito-create-pool`, `studio.cognito-create-pool-refused-name`,
// `studio.cognito-edit-pool-keeps-what-the-form-does-not-offer`, `studio.cognito-edit-pool-with-mfa-is-not-offered`,
// `studio.cognito-delete-pool-from-the-list`, `studio.cognito-delete-protected-pool-is-refused`.
//
// Each check names its pools with its own prefix `<p>` and deletes every pool under it when it ends
// (`CognitoSeeded`), those the screen made included. What the emulator holds is read directly. Words, direct calls
// and readers: `services/cognito/cognito.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import type { Ctx } from './support/check';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  alertContents,
  alertHeaders,
  alerts,
  answered,
  CANNOT_EDIT,
  CANNOT_EDIT_REASON,
  CHANGED_WHILE_EDITING,
  chooseOption,
  codeAndMessage,
  CognitoSeeded,
  confirmWith,
  CONFIRM_FIELD,
  countSent,
  CREATE_USER_POOL,
  CREATE_USER_POOL_PATH,
  DELETE,
  deletePoolHeading,
  dialogHeader,
  dialogOf,
  disabledReason,
  EDIT,
  EDIT_USER_POOL,
  editorOf,
  editUserPoolPath,
  errorOf,
  eventually,
  expectAlert,
  expectFlash,
  expectHeading,
  expectNoPoolRow,
  expectPairValues,
  expectRows,
  expectShown,
  failed,
  findPoolRow,
  finish,
  flashItems,
  heldPool,
  isOperation,
  listOf,
  open,
  openPool,
  openPoolRow,
  POOL_DELETE_SENTENCE,
  POOL_NAME_CHARACTERS,
  poolCreated,
  poolDeleted,
  poolDirect,
  poolSaved,
  poolsNamed,
  passwordPolicy,
  PROTECTION_WARNING,
  refusalDirect,
  rowsIn,
  SAVE_CHANGES,
  screen,
  selectOf,
  tableTitled,
  USER_POOLS,
  USER_POOLS_PATH,
  userPoolPath,
} from './services/cognito/cognito';

const NAME = 'User pool name';
const SIGN_IN = 'Users sign in with';
const MINIMUM = 'Minimum length';
const PROTECTION = 'Deletion protection';
const REQUIREMENTS = ['Require upper case letters', 'Require lower case letters', 'Require numbers', 'Require symbols'];

/** The tags a pool's page shows, as key and value. */
async function expectTags(page: Page, want: { key: string; value: string }[]): Promise<void> {
  await expectRows(
    tableTitled(screen(page).main, 'Tags'),
    (row) => ({ key: row.Key ?? '', value: row.Value ?? '' }),
    want,
    'the tags of the pool',
  );
}

/**
 * Opens the page of the pool `id` under the name the emulator reports now, follows "Edit" and waits for the form to
 * start from the pool: its name entered.
 */
async function toEdit(page: Page, ctx: Ctx, port: number, id: string): Promise<void> {
  const direct = await heldPool(ctx, port, id);
  await open(page, userPoolPath(id), direct.Name);
  await screen(page).link(EDIT).click(ACTION);
  await expect(page, 'the address of the edit form').toHaveURL(addressOf(editUserPoolPath(id)), { timeout: 15_000 });
  await expectHeading(page, EDIT_USER_POOL);
  await expect(screen(page).input(NAME), 'the form starts from the name').toHaveValue(direct.Name, {
    timeout: 15_000,
  });
}

test('studio.cognito-create-pool', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-make');
  const seeded = new CognitoSeeded(ctx, port, p);
  const name = `${p}-make`;
  expect(await poolsNamed(ctx, port, name), 'no pool of that name before').toEqual([]);

  await lines.line(
    'Open Create user pool from User pools → "Username" is chosen for sign-in, the minimum length is 8, the four requirements are on, deletion protection is off, the tier is "Essentials"',
    async () => {
      const s = screen(page);
      await open(page, USER_POOLS_PATH, USER_POOLS);
      await listOf(page).linkButton(CREATE_USER_POOL).first().click(ACTION);
      await expect(page, 'the address of Create user pool').toHaveURL(addressOf(CREATE_USER_POOL_PATH), {
        timeout: 15_000,
      });
      await expectHeading(page, CREATE_USER_POOL);
      await expectShown(selectOf(s.field(SIGN_IN)), ['Username'], 'what is chosen for sign-in');
      await expect(s.input(MINIMUM), 'the minimum length').toHaveValue('8');
      for (const requirement of REQUIREMENTS) await expect(s.checkbox(requirement), requirement).toBeChecked();
      await expect(s.checkbox(PROTECTION), 'deletion protection').not.toBeChecked();
      await expectShown(selectOf(s.field('Tier')), ['Essentials'], 'the tier chosen');
    },
  );

  await lines.line(
    'Enter the name `<p>-make`, choose "Email", set the minimum length to 10, turn "require symbols" off, turn deletion protection on, add the tag `team` = `core`, create → the new pool\'s page opens at the address of its id with "User pool `<p>-make` created." and shows those values',
    async () => {
      const s = screen(page);
      const editor = editorOf(s.main);
      await open(page, CREATE_USER_POOL_PATH, CREATE_USER_POOL);
      await s.input(NAME).fill(name, ACTION);
      await chooseOption(s.field(SIGN_IN), 'email');
      await expectShown(selectOf(s.field(SIGN_IN)), ['Email'], 'what is chosen for sign-in');
      await s.input(MINIMUM).fill('10', ACTION);
      await s.checkbox('Require symbols').setChecked(false, ACTION);
      await s.checkbox(PROTECTION).setChecked(true, ACTION);
      await editor.add('Add tag').click(ACTION);
      await editor.input(1, 1).fill('team', ACTION);
      await editor.input(1, 2).fill('core', ACTION);
      await answered(page, 'CreateUserPool', () => s.button(CREATE_USER_POOL).click(ACTION));

      const made = await eventually(5_000, () => poolsNamed(ctx, port, name), (held) => held.length > 0);
      expect(made.length, 'the pools of that name, directly').toBe(1);
      const id = made[0]?.Id ?? '';
      await expect(page, "the address of the new pool's page").toHaveURL(addressOf(userPoolPath(id)), {
        timeout: 15_000,
      });
      await expectHeading(page, name);
      await expectFlash(page, 'success', poolCreated(name));
      await expectPairValues(s.main, {
        'User pool ID': id,
        [SIGN_IN]: 'Email',
        [MINIMUM]: '10',
        Symbols: 'Not required',
        [PROTECTION]: 'On',
        Tier: 'Essentials',
      });
      await expectTags(page, [{ key: 'team', value: 'core' }]);
    },
  );

  await lines.line(
    'The emulator reports one pool named `<p>-make`, with `UsernameAttributes` `email`, the minimum length 10, symbols not required and the three other requirements on, deletion protection `ACTIVE`, the tier `ESSENTIALS` and the tag `team` = `core`',
    async () => {
      const named = await poolsNamed(ctx, port, name);
      expect(named.length, 'the pools of that name, directly').toBe(1);
      const pool = await heldPool(ctx, port, named[0]?.Id ?? '');
      const policy = pool.Policies?.PasswordPolicy;
      expect(
        {
          signIn: pool.UsernameAttributes,
          minimum: policy?.MinimumLength,
          symbols: policy?.RequireSymbols,
          upper: policy?.RequireUppercase,
          lower: policy?.RequireLowercase,
          numbers: policy?.RequireNumbers,
          protection: pool.DeletionProtection,
          tier: pool.UserPoolTier,
          tags: pool.UserPoolTags,
        },
        'the pool, directly',
      ).toEqual({
        signIn: ['email'],
        minimum: 10,
        symbols: false,
        upper: true,
        lower: true,
        numbers: true,
        protection: 'ACTIVE',
        tier: 'ESSENTIALS',
        tags: { team: 'core' },
      });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-create-pool-refused-name', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-bad');
  const seeded = new CognitoSeeded(ctx, port, p);
  const name = `${p}-bad/name`;

  await lines.line(
    'On Create user pool enter the name `<p>-bad/name` and create → the name\'s field says which characters a name may hold, the form stays with what was entered, and the emulator reports no pool of that name',
    async () => {
      const s = screen(page);
      await open(page, CREATE_USER_POOL_PATH, CREATE_USER_POOL);
      const sent = countSent(page, 'CreateUserPool');
      await s.input(NAME).fill(name, ACTION);
      await s.button(CREATE_USER_POOL).click(ACTION);
      await expectShown(errorOf(s.field(NAME)), [POOL_NAME_CHARACTERS], "the name's field says its rule");
      await expect(s.input(NAME), 'the name stays entered').toHaveValue(name);
      await expect(page, 'the form stays').toHaveURL(addressOf(CREATE_USER_POOL_PATH));
      await expectHeading(page, CREATE_USER_POOL);
      expect(sent(), 'the CreateUserPool calls the form sent').toBe(0);
      expect(await poolsNamed(ctx, port, name), 'the pools of that name, directly').toEqual([]);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-edit-pool-keeps-what-the-form-does-not-offer', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-edit');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-edit`, {
    AutoVerifiedAttributes: ['email'],
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
    DeviceConfiguration: { ChallengeRequiredOnNewDevice: true, DeviceOnlyRememberedOnUserPrompt: false },
    Policies: passwordPolicy({ MinimumLength: 12, PasswordHistorySize: 3 }),
    UserPoolTags: { a: '1' },
  });
  const asMade = await heldPool(ctx, port, pool.id);

  await lines.line(
    'Open its page, "Edit" → the form is titled "Edit user pool" and starts from the pool: the name, the minimum length 12, the tag',
    async () => {
      const s = screen(page);
      const editor = editorOf(s.main);
      await toEdit(page, ctx, port, pool.id);
      await expect(s.input(NAME), 'the name').toHaveValue(pool.name);
      await expect(s.input(MINIMUM), 'the minimum length').toHaveValue('12');
      await expect(editor.rows, 'one tag row').toHaveCount(1);
      await expect(editor.input(1, 1), "the tag's key").toHaveValue('a');
      await expect(editor.input(1, 2), "the tag's value").toHaveValue('1');
    },
  );

  await lines.line(
    'Set the minimum length to 14, turn deletion protection on, change the tag\'s value to `2`, save → the pool\'s page opens with "User pool `<p>-edit` saved." and shows 14, "On" and the tag',
    async () => {
      const s = screen(page);
      const editor = editorOf(s.main);
      await toEdit(page, ctx, port, pool.id);
      await s.input(MINIMUM).fill('14', ACTION);
      await s.checkbox(PROTECTION).setChecked(true, ACTION);
      await editor.input(1, 2).fill('2', ACTION);
      await answered(page, 'UpdateUserPool', () => s.button(SAVE_CHANGES).click(ACTION));
      await expect(page, "the address of the pool's page").toHaveURL(addressOf(userPoolPath(pool.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, pool.name);
      await expectFlash(page, 'success', poolSaved(pool.name));
      await expectPairValues(s.main, { [MINIMUM]: '14', [PROTECTION]: 'On' });
      await expectTags(page, [{ key: 'a', value: '2' }]);
    },
  );

  await lines.line(
    'The emulator reports the minimum length 14, the history still 3, deletion protection `ACTIVE`, the tag `a` = `2`, and `AutoVerifiedAttributes`, the administrators setting and the device configuration as they were made',
    async () => {
      const held = await heldPool(ctx, port, pool.id);
      expect(
        {
          minimum: held.Policies?.PasswordPolicy?.MinimumLength,
          history: held.Policies?.PasswordPolicy?.PasswordHistorySize,
          protection: held.DeletionProtection,
          tags: held.UserPoolTags,
        },
        'what the save changed and the history, directly',
      ).toEqual({ minimum: 14, history: 3, protection: 'ACTIVE', tags: { a: '2' } });
      expect(asMade.AutoVerifiedAttributes, 'the pool was made with AutoVerifiedAttributes').toEqual(['email']);
      expect(asMade.AdminCreateUserConfig?.AllowAdminCreateUserOnly, 'the pool was made for administrators only').toBe(
        true,
      );
      expect(asMade.DeviceConfiguration?.ChallengeRequiredOnNewDevice, 'the pool was made with a device configuration').toBe(
        true,
      );
      expect(
        {
          verified: held.AutoVerifiedAttributes,
          administrators: held.AdminCreateUserConfig,
          devices: held.DeviceConfiguration,
        },
        'what the form does not offer, directly, as it was made',
      ).toEqual({
        verified: asMade.AutoVerifiedAttributes,
        administrators: asMade.AdminCreateUserConfig,
        devices: asMade.DeviceConfiguration,
      });
    },
  );

  await lines.line(
    'Open "Edit" again; change the tier to `PLUS` outside; in the form change the name to `<p>-edit-2` and save → saved, and the emulator reports the name `<p>-edit-2` and the tier `PLUS`',
    async () => {
      const s = screen(page);
      await toEdit(page, ctx, port, pool.id);
      await seeded.updatePool(pool.id, { UserPoolTier: 'PLUS' });
      await s.input(NAME).fill(`${p}-edit-2`, ACTION);
      await answered(page, 'UpdateUserPool', () => s.button(SAVE_CHANGES).click(ACTION));
      await expectFlash(page, 'success', poolSaved(`${p}-edit-2`));
      const held = await heldPool(ctx, port, pool.id);
      expect({ name: held.Name, tier: held.UserPoolTier }, 'the name and the tier, directly').toEqual({
        name: `${p}-edit-2`,
        tier: 'PLUS',
      });
    },
  );

  await lines.line(
    'Open "Edit" again; change the name to `<p>-edit-3` outside; in the form change the name to `<p>-edit-4` and save → the form says "This user pool changed while you were editing it" and names the name with `<p>-edit-3`, `<p>-edit-4` stays entered, and the emulator still reports `<p>-edit-3`; save again → saved, and the emulator reports `<p>-edit-4`',
    async () => {
      const s = screen(page);
      await toEdit(page, ctx, port, pool.id);
      await seeded.updatePool(pool.id, { PoolName: `${p}-edit-3` });
      const sent = countSent(page, 'UpdateUserPool');
      await s.input(NAME).fill(`${p}-edit-4`, ACTION);
      await answered(page, 'DescribeUserPool', () => s.button(SAVE_CHANGES).click(ACTION));
      // What a save says of itself is the form's one alert region; the area's own note above the form is none of it.
      const feedback = s.main.getByRole('alert');
      await expectShown(alertHeaders(feedback), [CHANGED_WHILE_EDITING], 'the form says the pool changed');
      await expectShown(
        alerts(feedback).getByRole('listitem'),
        [`${NAME} (now ${p}-edit-3)`],
        'the form names the name with what it is now',
      );
      await expect(s.input(NAME), 'the name stays entered').toHaveValue(`${p}-edit-4`);
      await expect(page, 'the form stays').toHaveURL(addressOf(editUserPoolPath(pool.id)));
      expect(sent(), 'the UpdateUserPool calls the first save sent').toBe(0);
      expect((await heldPool(ctx, port, pool.id)).Name, 'the name after the first save, directly').toBe(`${p}-edit-3`);

      await answered(page, 'UpdateUserPool', () => s.button(SAVE_CHANGES).click(ACTION));
      await expectFlash(page, 'success', poolSaved(`${p}-edit-4`));
      expect((await heldPool(ctx, port, pool.id)).Name, 'the name after the second save, directly').toBe(`${p}-edit-4`);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-edit-pool-with-mfa-is-not-offered', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-mfa');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-mfa`);
  await seeded.optionalMfa(pool.id);

  await lines.line(
    'Open its page → MFA "Optional", and "Edit" is unavailable and says Studio cannot edit this user pool yet',
    async () => {
      const s = screen(page);
      await openPool(page, pool);
      await expectPairValues(s.main, { 'Multi-factor authentication': 'Optional' });
      await expect(s.button(EDIT), '"Edit" is drawn').toBeVisible();
      await expect(s.button(EDIT), '"Edit" is unavailable').toBeDisabled();
      await expect(s.link(EDIT), 'no "Edit" that leads to the form').toHaveCount(0);
      await s.button(EDIT).hover(ACTION);
      await expectShown(disabledReason(page), [CANNOT_EDIT_REASON], 'the reason "Edit" gives');
    },
  );

  await lines.line(
    'Open the address of its edit form → "Studio cannot edit this user pool yet" with the way back to the pool\'s page, and no form; the emulator still reports its MFA `OPTIONAL`',
    async () => {
      const s = screen(page);
      await open(page, editUserPoolPath(pool.id), EDIT_USER_POOL);
      // Here the words are a heading of the page's content, not a state in strong type.
      await expect(
        s.main.getByRole('heading', { name: CANNOT_EDIT, exact: true }),
        'the page says Studio cannot edit the pool',
      ).toBeVisible({ timeout: 15_000 });
      await expect(s.input(NAME), 'no form: no name field').toHaveCount(0);
      await expect(s.button(SAVE_CHANGES), 'no form: nothing to save with').toHaveCount(0);
      await s.link(`Back to ${pool.name}`).click(ACTION);
      await expect(page, "the way back leads to the pool's page").toHaveURL(addressOf(userPoolPath(pool.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, pool.name);
      expect((await heldPool(ctx, port, pool.id)).MfaConfiguration, 'the MFA of the pool, directly').toBe('OPTIONAL');
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-delete-pool-from-the-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-del');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-del`);
  await seeded.user(pool.id, `${p}-del-user`);
  await seeded.client(pool.id, `${p}-del-client`);

  /** On User pools: goes to the page of the pool's row, selects the row and presses "Delete". */
  const openDialog = async () => {
    const s = listOf(page);
    const found = await openPoolRow(page, pool.id);
    await rowsIn(s.table).nth(found.at).getByRole('radio').check(ACTION);
    await s.button(DELETE).click(ACTION);
    await expect(dialogOf(page), 'the dialog').toBeVisible();
  };

  await lines.line(
    'On User pools select its row, "Delete" → the dialog names the pool and its id and says its users and clients go with it; "Delete" is unavailable until `delete` is typed',
    async () => {
      await openDialog();
      const dialog = dialogOf(page);
      const del = dialog.getByRole('button', { name: DELETE, exact: true });
      await expectShown(dialogHeader(page), [deletePoolHeading(pool.name)], 'the dialog names the pool');
      await expect(dialog.getByText(`User pool ID ${pool.id}`, { exact: true }), "the dialog names the pool's id").toBeVisible();
      await expect(
        dialog.getByText(POOL_DELETE_SENTENCE, { exact: true }),
        'the dialog says its users and clients go with it',
      ).toBeVisible();
      await expect(del, '"Delete" before anything is typed').toBeDisabled();
      await dialog.getByLabel(CONFIRM_FIELD, { exact: true }).fill('delet', ACTION);
      await expect(del, '"Delete" with `delet` typed').toBeDisabled();
      await dialog.getByLabel(CONFIRM_FIELD, { exact: true }).fill('delete', ACTION);
      await expect(del, '"Delete" with `delete` typed').toBeEnabled();
    },
  );

  await lines.line(
    'Type `delete` and delete → "User pool `<p>-del` deleted." is shown, the list no longer has the row, and the emulator reports that it holds no pool of that id',
    async () => {
      if ((await dialogOf(page).count()) === 0) await openDialog();
      // The delete has the list read again: that read is waited for, so that the rows looked at are its rows.
      const readAgain = page.waitForResponse((r) => isOperation(r.request().headers(), 'ListUserPools'), {
        timeout: 30_000,
      });
      await answered(page, 'DeleteUserPool', () => confirmWith(page, 'delete', DELETE));
      await readAgain;
      await expectFlash(page, 'success', poolDeleted(pool.name));
      await expect(dialogOf(page), 'the dialog after the delete').toHaveCount(0);
      // The list once settled after that read (rows shown from before it are waited through); then User pools
      // opened anew, every page.
      await expectNoPoolRow(page, pool.id, 'the settled list no longer has the row');
      await open(page, USER_POOLS_PATH, USER_POOLS);
      expect(await findPoolRow(page, pool.id), 'the row of the pool on any page of User pools opened again').toBeNull();
      expect(
        await eventually(5_000, () => poolDirect(ctx, port, pool.id), (held) => held === null),
        'the pool of that id, directly',
      ).toBeNull();
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-delete-protected-pool-is-refused', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-kept');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-kept`, { DeletionProtection: 'ACTIVE' });

  /** On the pool's page: presses "Delete". */
  const openDialog = async () => {
    await openPool(page, pool);
    await screen(page).button(DELETE).click(ACTION);
    await expect(dialogOf(page), 'the dialog').toBeVisible();
  };

  await lines.line(
    'On its page "Delete" → the dialog says deletion protection is on and that the emulator will refuse',
    async () => {
      await openDialog();
      await expectShown(dialogHeader(page), [deletePoolHeading(pool.name)], 'the dialog names the pool');
      await expectShown(alertContents(dialogOf(page)), [PROTECTION_WARNING], 'the dialog warns of deletion protection');
    },
  );

  await lines.line(
    "Type `delete` and delete → the dialog stays open and shows `DeleteUserPool` with the emulator's reason; the emulator still reports the pool",
    async () => {
      const refusal = await refusalDirect(ctx, port, 'DeleteUserPool', { UserPoolId: pool.id });
      if ((await dialogOf(page).count()) === 0) await openDialog();
      const dialog = dialogOf(page);
      await answered(page, 'DeleteUserPool', () => confirmWith(page, 'delete', DELETE));
      await expectAlert(dialog, failed('DeleteUserPool'), codeAndMessage(refusal));
      await expect(dialog, 'the dialog stays open').toBeVisible();
      await expect(flashItems(page, 'success'), 'no result says the pool was deleted').toHaveCount(0);
      expect(await poolDirect(ctx, port, pool.id), 'the pool, directly').not.toBeNull();
    },
  );

  await lines.line(
    'Close the dialog, turn deletion protection off in "Edit" and save, delete from the page again → User pools opens with "User pool `<p>-kept` deleted.", and the emulator holds no pool of that id',
    async () => {
      const s = screen(page);
      if ((await dialogOf(page).count()) === 0) await openDialog();
      await dialogOf(page).getByRole('button', { name: 'Cancel', exact: true }).click(ACTION);
      await expect(dialogOf(page), 'the dialog after it is closed').toHaveCount(0);

      await s.link(EDIT).click(ACTION);
      await expectHeading(page, EDIT_USER_POOL);
      await expect(s.input(NAME), 'the form starts from the name').toHaveValue(pool.name, { timeout: 15_000 });
      await s.checkbox(PROTECTION).setChecked(false, ACTION);
      await answered(page, 'UpdateUserPool', () => s.button(SAVE_CHANGES).click(ACTION));
      await expectFlash(page, 'success', poolSaved(pool.name));
      await expectHeading(page, pool.name);
      await expectPairValues(s.main, { [PROTECTION]: 'Off' });

      await s.button(DELETE).click(ACTION);
      await answered(page, 'DeleteUserPool', () => confirmWith(page, 'delete', DELETE));
      await expect(page, 'User pools opens').toHaveURL(addressOf(USER_POOLS_PATH), { timeout: 15_000 });
      await expectHeading(page, USER_POOLS);
      await expectFlash(page, 'success', poolDeleted(pool.name));
      expect(
        await eventually(5_000, () => poolDirect(ctx, port, pool.id), (held) => held === null),
        'the pool of that id, directly',
      ).toBeNull();
    },
  );

  await finish(lines, seeded);
});
