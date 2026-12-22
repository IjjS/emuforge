import { expect, startStack, test } from './support';
import { resourceKinds } from './support/aws-entries';
import { addTag, formField, triggerOf } from './support/form-choices';
import { ACTION } from './support/frame';
import { action, button, confirmField, dialogOf, expectSuccess, open, radio, ZONE } from './services/ecr/ecr';
import { chooseArn } from './services/ecr/rule-screen';
import { expectUpdated, filters, templates } from './services/ecr/template-fixtures';
import { application, details, filterInputs, findRow, openRow, PATH, TITLE } from './services/ecr/template-screen';

test.use({ timezoneId: ZONE.timeZone });

test('studio.ecr-templates-list-external', async ({ ctx, page }) => {
  const g = templates(ctx, (await startStack(ctx)).emulatorPort);
  await g.make({
    ...(await g.populated()),
    appliedFor: ['REPLICATION', 'CREATE_ON_PUSH', 'REPLICATION'],
    resourceTags: [
      { Key: 'same', Value: 'first' },
      { Key: '', Value: 'blank' },
      { Key: 'same', Value: 'last' },
    ],
  });
  await g.ecr.updateRepositoryCreationTemplate({ prefix: g.prefix, imageTagMutability: 'IMMUTABLE' });
  const direct = await g.read();
  await page.goto('/aws/ecr');
  await resourceKinds(page).getByRole('link', { name: TITLE, exact: true }).click(ACTION);
  await openRow(page, direct);
  await details(page, direct);
});

test('studio.ecr-templates-create', async ({ ctx, page }) => {
  const g = templates(ctx, (await startStack(ctx)).emulatorPort);
  const prefix = g.own();
  const role = await g.role();
  const key = await g.key('alias');
  await g.absent();
  await open(page, PATH, TITLE);
  const main = page.getByRole('main');
  await action(main, 'Create template').click(ACTION);
  await main.getByRole('textbox', { name: 'Prefix', exact: true }).fill(prefix + '/');
  const appliedFor = ['REPLICATION', 'CREATE_ON_PUSH'];
  for (const value of appliedFor) await application(main, value).check(ACTION);
  await radio(main, 'IMMUTABLE_WITH_EXCLUSION').check(ACTION);
  await button(main, 'Add filter').click(ACTION);
  await filterInputs(main).fill('dev*');
  await radio(main, 'KMS').check(ACTION);
  await chooseArn(main, 'KMS key', key);
  await chooseArn(main, 'Custom role', role);
  await addTag(main, 'team', 'dev');
  await button(main, 'Create template').click(ACTION);
  await expectSuccess(page, `Created template ${prefix}.`);
  const direct = await g.read();
  expect(direct.template).toMatchObject({
    prefix,
    appliedFor,
    customRoleArn: role,
    encryptionConfiguration: { encryptionType: 'KMS', kmsKey: key },
    resourceTags: [{ Key: 'team', Value: 'dev' }],
    imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: filters('dev*'),
  });
  expect(await findRow(page, prefix)).toMatchObject({ Prefix: prefix, 'Applied for': appliedFor.join(', ') });
});

test('studio.ecr-templates-edit', async ({ ctx, page }) => {
  const g = templates(ctx, (await startStack(ctx)).emulatorPort);
  const before = await g.make(await g.populated());
  const t = before.template;
  await open(page, PATH, TITLE);
  await openRow(page, before);
  const main = page.getByRole('main');
  await action(main, 'Edit').click(ACTION);
  await expect(triggerOf(formField(main, 'Custom role'))).toContainText(t.customRoleArn!);
  await expect(triggerOf(formField(main, 'KMS key'))).toContainText(t.encryptionConfiguration!.kmsKey!);
  await expect(radio(main, t.encryptionConfiguration!.encryptionType!)).toBeChecked();
  await expect(radio(main, t.imageTagMutability!)).toBeChecked();
  const inputs = filterInputs(main);
  await expect(inputs).toHaveCount(t.imageTagMutabilityExclusionFilters!.length);
  for (const [i, f] of t.imageTagMutabilityExclusionFilters!.entries())
    await expect(inputs.nth(i)).toHaveValue(f.filter!);
  const description = main.getByRole('textbox', { name: 'Description', exact: true });
  await expect(description).toHaveValue(t.description!);
  await description.fill('');
  for (const app of t.appliedFor!) {
    await expect(application(main, app)).toBeChecked();
    await application(main, app).uncheck(ACTION);
  }
  await expect(application(main, 'CREATE_ON_PUSH')).not.toBeChecked();
  await application(main, 'CREATE_ON_PUSH').check(ACTION);
  await radio(main, 'MUTABLE').check(ACTION);
  await button(main, 'Save changes').click(ACTION);
  await expectSuccess(page, `Updated template ${g.prefix}.`);
  const direct = await g.read();
  expectUpdated(
    t,
    { prefix: g.prefix, description: '', appliedFor: ['CREATE_ON_PUSH'], imageTagMutability: 'MUTABLE' },
    direct.template,
  );
  await details(page, direct);
});

test('studio.ecr-templates-delete', async ({ ctx, page }) => {
  const g = templates(ctx, (await startStack(ctx)).emulatorPort);
  const target = await g.make();
  const neighbor = g.prefix + '-neighbor';
  const other = await g.make({ prefix: neighbor, appliedFor: ['REPLICATION'] });
  await open(page, PATH, TITLE);
  await openRow(page, target);
  await button(page.getByRole('main'), 'Delete').click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog.header).toHaveText(`Delete template ${g.prefix}?`);
  const field = confirmField(page, 'Prefix');
  await field.fill(neighbor);
  await expect(dialog.action('Delete')).toBeDisabled();
  await field.fill(g.prefix);
  await dialog.action('Delete').click(ACTION);
  await expect(dialog.modal).toBeHidden();
  await expectSuccess(page, `Deleted template ${g.prefix}.`);
  expect(await findRow(page, g.prefix)).toBeUndefined();
  await g.absent();
  expect(await g.read(neighbor)).toEqual(other);
});
