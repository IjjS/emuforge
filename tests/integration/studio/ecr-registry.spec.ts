import { expect, test } from './support';
import { resourceKinds } from './support/aws-entries';
import { ACTION } from './support/frame';
import { button, confirmField, dialogOf, expectSuccess, NEXT_PAGE, open, selectRow } from './services/ecr/ecr';
import { chooseArn } from './services/ecr/rule-screen';
import { scope, blob, scanning, signing } from './services/ecr/registry-fixtures';
import {
  setup,
  headerLink,
  inspect,
  settings,
  title,
  listed,
  exclusionTable,
  documentShown,
  policySection,
} from './services/ecr/registry-screen';

test('studio.ecr-registry-inspect', async ({ ctx, page }) => {
  const g = await setup(ctx);
  await g.seedPolicy();
  await g.replicate(g.mixed);
  await g.ecr.putRegistryScanningConfiguration(scanning('ENHANCED', 'dev*', 'prod*'));
  await g.sign([signing(g.profileArn, 'dev*', 'prod*'), signing(g.profileArn + 'B')]);
  await g.ecr.putAccountSetting({ name: scope, value: 'V2' });
  await g.ecr.putAccountSetting({ name: blob, value: 'ENABLED' });
  await open(page, '/aws/ecr/repositories', 'Repositories');
  await headerLink(page, 'Registry settings').click(ACTION);
  await inspect(page, g);
});

for (const mode of ['create', 'edit', 'delete']) {
  test('studio.ecr-registry-' + mode + '-policy', async ({ ctx, page }) => {
    const g = await setup(ctx);
    const before = mode === 'create' ? '' : await g.seedPolicy();
    if (!before) await g.noPolicy();
    await open(page, settings, 'Registry settings');
    const section = policySection(page);
    if (before) await documentShown(page, before);
    else await expect(section).toContainText('No registry policy');
    const dialog = dialogOf(page);
    if (mode === 'delete') {
      await button(section, 'Delete registry policy').click(ACTION);
      await confirmField(page, 'To confirm, type delete.').fill('delete');
      await dialog.action('Delete').click(ACTION);
      await expectSuccess(page, 'Registry policy deleted.');
      await expect(section).toContainText('No registry policy');
      await g.noPolicy();
    } else {
      await button(section, before ? 'Edit registry policy' : 'Create registry policy').click(ACTION);
      const editor = dialog.content.getByRole('textbox', { name: 'Registry policy', exact: true });
      await expect(editor).toHaveValue(before);
      const policyText = before
        ? (await editor.inputValue()).replace('ecr:ReplicateImage', 'ecr:BatchImportUpstreamImage')
        : g.policy();
      expect(JSON.parse(policyText)).toEqual(JSON.parse(g.policy(mode === 'edit')));
      await editor.fill(policyText);
      await dialog.action('Save changes').click(ACTION);
      await expectSuccess(page, 'Registry policy saved.');
      await documentShown(page, await g.saved(policyText));
    }
  });
}

test('studio.ecr-exclusions-list', async ({ ctx, page }) => {
  const g = await setup(ctx);
  await g.exclusions(27);
  await page.goto('/aws/ecr');
  await resourceKinds(page).getByRole('link', { name: title, exact: true }).click(ACTION);
  const first = await g.ecr.listPullTimeUpdateExclusions({ maxResults: 25 });
  expect(first.nextToken).toBeTruthy();
  await listed(page, first.pullTimeUpdateExclusions!);
  await page.getByRole('main').locator(NEXT_PAGE).click(ACTION);
  const last = await g.ecr.listPullTimeUpdateExclusions({ maxResults: 25, nextToken: first.nextToken });
  expect(last.nextToken).toBeUndefined();
  await listed(page, last.pullTimeUpdateExclusions!);
});

test('studio.ecr-exclusions-register', async ({ ctx, page }) => {
  const g = await setup(ctx);
  const arn = await g.principal('user');
  expect(await g.members()).toEqual([]);
  await open(page, settings, 'Registry settings');
  const main = page.getByRole('main');
  await headerLink(page, title).click(ACTION);
  await button(main, 'Register exclusion').click(ACTION);
  const dialog = dialogOf(page);
  await chooseArn(dialog.content, 'IAM principal', arn);
  await dialog.action('Register exclusion').click(ACTION);
  await expectSuccess(page, 'Exclusion registered for ' + arn + '.');
  await listed(page, [arn]);
  expect(await g.members()).toEqual([arn]);
});

test('studio.ecr-exclusions-remove', async ({ ctx, page }) => {
  const g = await setup(ctx);
  const [arn, other] = await g.exclusions();
  await open(page, '/aws/ecr/pull-time-update-exclusions', title);
  await listed(page, await g.members());
  await selectRow(exclusionTable(page), 'Principal ARN', arn!);
  await button(page.getByRole('main'), 'Remove').click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog.content).toContainText(arn!);
  await confirmField(page, 'To confirm, type “remove” in the field.').fill('remove');
  await dialog.action('Remove').click(ACTION);
  await expectSuccess(page, 'Exclusion removed for ' + arn + '.');
  await listed(page, [other!]);
  expect(await g.members()).toEqual([other]);
});
