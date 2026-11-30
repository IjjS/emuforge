import { test, expect } from './support';
import { formField, openSelect } from './support/form-choices';
import { SEOUL } from './support/service-screens';
import { fixture, localKey, waitForPurge } from './services/secretsmanager/fixture';
import {
  button,
  detail,
  revealedText,
  expectRevealedText,
  listPath,
  modal,
  submit,
  success,
  textbox,
  ui,
} from './services/secretsmanager/screen';

test.use({ timezoneId: SEOUL.timeZone });

test('studio.secretsmanager-store-generated', async ({ ctx, page }) => {
  const f = await fixture(ctx, true);
  const key = await localKey(ctx, f.emulatorPort);
  await page.goto(listPath + '/create');
  await textbox(page, 'Secret name').fill(f.name);
  await button(page, 'Generate password').click();
  const input = textbox(page, 'Secret value');
  await expect(input).not.toHaveValue('');
  const generated = await input.inputValue();
  await textbox(page, 'Description - optional').fill('Generated fixture');
  await (await openSelect(formField(page.getByRole('main'), 'KMS key'))).choose(key);
  const tags = ui.findAttributeEditor();
  await page.locator(tags.findAddButton().toSelector()).click();
  for (const [i, value] of ['purpose', 'test'].entries()) {
    await page
      .locator(
        tags
          .findRow(1)
          .findField(i + 1)
          .findControl()
          .toSelector(),
      )
      .getByRole('textbox')
      .fill(value);
  }
  await button(page, 'Store a secret').click();
  await expect(page).toHaveURL(
    (url) => url.pathname === listPath + '/detail' && url.searchParams.get('name') === f.name,
  );
  await expect(page.getByText('Generated fixture', { exact: true })).toBeVisible();
  await expect(button(page, 'Retrieve secret value')).toBeEnabled();
  expect((await f.value()).SecretString === generated).toBe(true);
  expect(await f.describe()).toMatchObject({
    Name: f.name,
    Description: 'Generated fixture',
    KmsKeyId: key,
    Tags: [{ Key: 'purpose', Value: 'test' }],
  });
});

test('studio.secretsmanager-put-value', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const first = await f.seed();
  await detail(page, f.name);
  await button(page, 'Store new version').click();
  await textbox(modal(page), 'Secret value').fill('New fixture value');
  await submit(page, 'Store new version');
  const updated = await f.value();
  expect(updated.VersionId).not.toBe(first.VersionId);
  expect(updated.SecretString).toBe('New fixture value');
  await expect(page.getByText(updated.VersionId!, { exact: true })).toBeVisible();
  await button(page, 'Retrieve secret value').click();
  await expectRevealedText(revealedText(page, updated.SecretString!), updated.SecretString!);
});

test('studio.secretsmanager-permanent-delete', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  await f.seed();
  await detail(page, f.name);
  await button(page, 'Permanently delete').click();
  await textbox(modal(page), 'Type ' + f.name + ' to confirm.').fill(f.name);
  await submit(page, 'Permanently delete');
  await expect(page).toHaveURL((url) => url.pathname === listPath);
  await expect(
    success(page).getByText('Secret ' + f.name + ' was permanently deleted.', { exact: true }),
  ).toBeVisible();
  await waitForPurge(f);
});
