import { expect, test } from './support';
import { addTag } from './support/form-choices';
import { crumbLink } from './support/aws-area';
import { fixture } from './services/kms/fixture';
import {
  A,
  B,
  create,
  describe,
  documentOf,
  external,
  inventory,
  member,
  policy,
  regional,
  tags,
} from './services/kms/regional';
import { prepare } from './services/kms/packages';
import { button, content, detail, flash, keyLink, list, openModal, tab, ui } from './services/kms/screen';
import { choose, confirm, files, rows, shown } from './services/kms/regional-screen';

test('studio.kms-create-specialized-key', async ({ ctx, page }) => {
  const { emulatorPort, prefix } = await fixture(ctx);
  const { a, b } = regional(ctx, emulatorPort);
  const outside = await create(b, { Description: prefix + '-outside', KeySpec: 'RSA_2048', KeyUsage: 'SIGN_VERIFY' });
  const signing = await describe(b, outside);
  const doc = documentOf(signing, prefix);
  await page.goto(list);
  const main = page.getByRole('main');
  await choose(main, 'Region', B);
  await keyLink(page, outside).click();
  await shown(page, signing, B);
  await crumbLink(page, 'Customer managed keys').click();
  await page.getByRole('link', { name: 'Create key' }).click();
  await page.getByRole('radio', { name: /External/ }).check();
  await page.getByRole('checkbox', { name: /Multi-Region key/ }).check();
  await page.getByRole('textbox', { name: 'Description' }).fill(prefix);
  await addTag(main, 'source', prefix);
  await page.getByRole('radio', { name: /Custom key policy/ }).check();
  await page.getByRole('textbox', { name: 'Policy document' }).fill(doc);
  await button(page, 'Create key').click();
  await flash(page, 'Key created.');
  const id = new URL(page.url()).pathname.split('/').pop()!;
  const m = await describe(b, id);
  expect(m).toMatchObject({
    KeyId: id,
    Description: prefix,
    KeyState: 'PendingImport',
    Origin: 'EXTERNAL',
    KeyUsage: 'ENCRYPT_DECRYPT',
    MultiRegionConfiguration: { MultiRegionKeyType: 'PRIMARY' },
  });
  expect((await member(b, id))?.KeyArn).toBe(m.Arn);
  expect(await member(a, id)).toBeUndefined();
  await shown(page, m, B);
  await tab(page, 'Labels').click();
  const direct = await tags(b, id);
  expect(direct).toEqual([{ TagKey: 'source', TagValue: prefix }]);
  const tag = rows(page, 'Tags');
  await expect(tag).toHaveCount(1);
  await expect(tag).toContainText(direct[0]!.TagKey!);
  await expect(tag).toContainText(direct[0]!.TagValue!);
  await tab(page, 'Access').click();
  const saved = await policy(b, id);
  expect(JSON.parse(saved)).toEqual(JSON.parse(doc));
  await expect(
    page.locator(ui.findContainer().toSelector()).filter({ has: page.getByRole('heading', { name: 'Key policy' }) }),
  ).toContainText(saved);
});

test('studio.kms-change-primary-region', async ({ ctx, page }) => {
  const { emulatorPort, prefix } = await fixture(ctx);
  const { a, b } = regional(ctx, emulatorPort);
  const id = await create(a, { MultiRegion: true, Description: prefix });
  await page.goto(detail(id) + '?region=' + A);
  await openModal(page, 'Create replica');
  await choose(content(page), 'Replica Region', B);
  await content(page)
    .getByRole('textbox', { name: 'Description' })
    .fill(prefix + '-replica');
  await confirm(page, 'Create replica');
  async function relationship(promoted: boolean) {
    const here = await describe(a, id),
      there = await describe(b, id);
    expect(here.Description).toBe(prefix);
    expect(there.Description).toBe(prefix + '-replica');
    expect(here.Arn).not.toBe(there.Arn);
    expect((await member(a, id))?.KeyArn).toBe(here.Arn);
    expect((await member(b, id))?.KeyArn).toBe(there.Arn);
    await shown(page, here, A);
    const related = rows(page, 'Related keys');
    await expect(related).toHaveCount(2);
    const [primary, replica] = promoted ? [there, here] : [here, there];
    for (const [i, m] of [primary, replica].entries()) {
      expect(m.MultiRegionConfiguration?.PrimaryKey?.Arn).toBe(primary.Arn);
      expect(m.MultiRegionConfiguration?.MultiRegionKeyType).toBe(i ? 'REPLICA' : 'PRIMARY');
      expect(m.KeyState).toBe('Enabled');
      for (const text of [m.Arn!, m.KeyState!, i ? 'Replica' : 'Primary', m === here ? A : B])
        await expect(related.nth(i)).toContainText(text);
    }
    return there;
  }
  const success = page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
  await expect(success).toContainText(['Replica created in ' + B + '.'], { timeout: 30000 });
  const replica = await relationship(false);
  await page.getByRole('link', { name: B }).click();
  await shown(page, replica, B);
  await page.getByRole('link', { name: A }).click();
  await openModal(page, 'Change primary Region');
  await choose(content(page), 'New primary Region', B);
  await expect(content(page)).toContainText('Make ' + B + ' the primary and ' + A + ' a replica?');
  await confirm(page, 'Change primary Region');
  await expect(success).toContainText([B + ' is now the primary Region.'], { timeout: 30000 });
  await relationship(true);
});

test('studio.kms-import-and-delete-material', async ({ ctx, page }) => {
  const { emulatorPort } = await fixture(ctx);
  const { b } = regional(ctx, emulatorPort);
  const id = await create(b, external);
  await page.goto(detail(id) + '?region=' + B);
  const add = 'Import key material',
    remove = 'Delete imported key material';
  await openModal(page, add);
  await files(page, await prepare(b, id));
  await confirm(page, add);
  async function compare() {
    const { metadata, materials } = await inventory(b, id);
    await shown(page, metadata, B);
    const records = rows(page, 'Key material');
    await expect(records).toHaveCount(materials.length);
    for (const [i, m] of materials.entries()) {
      for (const value of [m.KeyMaterialId, m.KeyMaterialState, m.ImportState])
        if (value) await expect(records.nth(i)).toContainText(value);
    }
    return metadata;
  }
  const imported = await compare();
  expect(imported.KeyState).toBe('Enabled');
  expect(imported.CurrentKeyMaterialId).toBeTruthy();
  await openModal(page, remove);
  await expect(content(page).getByRole('group', { name: 'Selected version' })).toContainText(
    imported.CurrentKeyMaterialId!,
  );
  await content(page)
    .getByRole('textbox', { name: 'Type ' + id })
    .fill(id);
  await confirm(page, remove);
  const after = await compare();
  expect(after.KeyState).toBe('PendingImport');
  expect(after.CurrentKeyMaterialId).toBeUndefined();
  await expect(rows(page, 'Key material')).not.toContainText([imported.CurrentKeyMaterialId!]);
});
