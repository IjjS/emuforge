import { test, expect } from './support';
import { formField, openSelect } from './support/form-choices';
import { creationDateText, SEOUL } from './support/service-screens';
import { fixture, localKey, waitForPurge } from './services/secretsmanager/fixture';
import {
  button,
  detail,
  expectSettledList,
  namedRowCell,
  revealedText,
  expectRevealedText,
  listPath,
  modal,
  secretLink,
  secretValue,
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

test('studio.secretsmanager-duplicate-name', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const before = await f.seed();
  await page.goto(listPath + '/create');
  await textbox(page, 'Secret name').fill(f.name);
  await textbox(page, 'Secret value').fill('Another value');
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().headers()['x-amz-target']?.endsWith('.CreateSecret') === true),
    button(page, 'Store a secret').click(),
  ]);
  expect(response.request().postDataJSON()).toMatchObject({ Name: f.name, SecretString: 'Another value' });
  expect(response.status()).toBe(400);
  const failure = await response.json();
  const serviceError = response.headers()['x-amzn-errortype'] ?? failure.__type ?? failure.code ?? failure.Code;
  expect(serviceError?.split('#').at(-1)?.split(':')[0]).toBe('ResourceExistsException');
  const reason = failure.Message ?? failure.message;
  expect(reason).toEqual(expect.stringMatching(/\S/));
  const alert = page.locator(ui.findAlert().findContent().toSelector()).filter({ hasText: reason });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(reason, { useInnerText: true });
  for (const [label, value] of [
    ['Secret name', f.name],
    ['Secret value', 'Another value'],
  ] as const) {
    const field = textbox(page, label);
    await expect(field).toBeVisible();
    await expect(field).toHaveValue(value);
  }
  expect(await f.value()).toMatchObject({ VersionId: before.VersionId, SecretString: 'fixture text' });
});

test('studio.secretsmanager-binary-create', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const bytes = Buffer.from([0, 128, 255, 0, 1]);
  await page.goto(listPath + '/create');
  await textbox(page, 'Secret name').fill(f.name);
  await page.locator(ui.findRadioGroup().findInputByValue('binary').toSelector()).check();
  await page.locator(ui.findFileUpload().findNativeInput().toSelector()).setInputFiles({
    name: 'local.bin',
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await button(page, 'Store a secret').click();
  await expect(page).toHaveURL(
    (url) => url.pathname === listPath + '/detail' && url.searchParams.get('name') === f.name,
  );
  await expect(button(page, 'Retrieve secret value')).toBeEnabled();
  expect(Buffer.from((await f.value()).SecretBinary!)).toEqual(bytes);
});

test('studio.secretsmanager-binary-retrieve', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  await f.seed({ SecretString: undefined, SecretBinary: Buffer.from([255, 11, 0, 192]) });
  const bytes = Buffer.from((await f.value()).SecretBinary!);
  await detail(page, f.name);
  await button(page, 'Retrieve secret value').click();
  await expect(secretValue(page)).toContainText('Base64');
  await expect(secretValue(page).getByText(bytes.toString('base64'), { exact: true })).toBeVisible();
});

test('studio.secretsmanager-description', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  await f.seed({ Description: 'Old description' });
  await detail(page, f.name);
  await button(page, 'Edit description').click();
  await textbox(modal(page), 'Description').fill('Revised description');
  await submit(page, 'Save changes');
  const actual = (await f.describe()).Description;
  expect(actual).toBe('Revised description');
  await expect(page.getByText(actual!, { exact: true })).toBeVisible();
});

test('studio.secretsmanager-change-key', async ({ ctx, page }) => {
  const f = await fixture(ctx, true);
  const first = await localKey(ctx, f.emulatorPort);
  const second = await localKey(ctx, f.emulatorPort);
  await f.seed({ KmsKeyId: first });
  await detail(page, f.name);
  await button(page, 'Change encryption key').click();
  await (await openSelect(formField(modal(page), 'KMS key'))).choose(second);
  await submit(page, 'Save changes');
  expect((await f.describe()).KmsKeyId).toBe(second);
  await expect(page.getByText(second, { exact: true })).toBeVisible();
});

for (const mode of ['add', 'edit', 'remove'] as const) {
  test('studio.secretsmanager-tag-' + mode, async ({ ctx, page }) => {
    const f = await fixture(ctx);
    await f.seed({ Tags: mode === 'add' ? [] : [{ Key: 'purpose', Value: 'original' }] });
    await detail(page, f.name);
    const open = { add: 'Add tag', edit: 'Edit tag purpose', remove: 'Remove tag purpose' }[mode];
    await button(page, open).click();
    if (mode === 'add') await textbox(modal(page), 'Tag key').fill('purpose');
    if (mode !== 'remove') await textbox(modal(page), 'Tag value').fill('revised');
    await submit(page, { add: 'Add tag', edit: 'Save tag', remove: 'Remove tag' }[mode]);
    const tags = (await f.describe()).Tags ?? [];
    const tag = tags.find((item) => item.Key === 'purpose');
    if (mode === 'remove') {
      expect(tag).toBeUndefined();
      const table = page.locator(ui.findTable().toSelector()).filter({ has: button(page, 'Add tag') });
      await expect(table.getByText('No tags', { exact: true })).toBeVisible();
      await expect(
        page
          .locator(ui.findTable().findRows().toSelector())
          .filter({ has: page.getByRole('rowheader', { name: 'purpose', exact: true }) }),
      ).toHaveCount(0);
    } else {
      expect(tag?.Value).toBe('revised');
      const edit = button(page, 'Edit tag purpose');
      const keyCell = await namedRowCell(page, edit, 1);
      const valueCell = await namedRowCell(page, edit, 2);
      await expect(keyCell).toBeVisible();
      await expect(keyCell).toHaveText(tag!.Key!);
      await expect(valueCell).toBeVisible();
      await expect(valueCell).toHaveText(tag!.Value!);
    }
  });
}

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

test('studio.secretsmanager-schedule-delete', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  await f.seed();
  await detail(page, f.name);
  await button(page, 'Schedule deletion').click();
  await modal(page).getByRole('spinbutton').fill('7');
  const before = Date.now();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().headers()['x-amz-target']?.endsWith('.DeleteSecret') === true),
    submit(page, 'Schedule deletion'),
  ]);
  expect(response.request().postDataJSON().RecoveryWindowInDays).toBe(7);
  const recoveryEnd = (await response.json()).DeletionDate * 1000;
  const deleted = (await f.describe()).DeletedDate!;
  expect(Math.abs(recoveryEnd - before - 7 * 86400000)).toBeLessThan(60000);
  await expect(page).toHaveURL((url) => url.pathname === listPath);
  await expectSettledList(page);
  await expect(secretLink(page, f.name)).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Include secrets scheduled for deletion' }).check();
  const row = page
    .locator(ui.findTable().findRows().toSelector())
    .filter({ has: page.getByRole('link', { name: f.name }) });
  await expect(row).toBeVisible();
  const rowIndex = await row.evaluate((el) => (el as HTMLTableRowElement).sectionRowIndex + 1);
  const table = ui.findTable();
  await expect(page.locator(table.findColumnHeaders().get(4).toSelector())).toContainText('Scheduled deletion');
  await expect(page.locator(table.findBodyCell(rowIndex, 4).toSelector())).toHaveText(
    creationDateText(deleted.toISOString(), SEOUL),
  );
});

test('studio.secretsmanager-restore', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  await f.seed();
  await f.client.deleteSecret({ SecretId: f.name, RecoveryWindowInDays: 7 });
  await page.goto(listPath);
  await page.getByRole('checkbox', { name: 'Include secrets scheduled for deletion' }).check();
  await secretLink(page, f.name).click();
  await button(page, 'Restore secret').click();
  await submit(page, 'Restore secret');
  expect((await f.describe()).DeletedDate).toBeUndefined();
  await expect(button(page, 'Schedule deletion')).toBeEnabled();
  await page.goto(listPath);
  await expect(secretLink(page, f.name)).toBeVisible();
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
