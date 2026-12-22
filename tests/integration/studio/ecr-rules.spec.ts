import { expect, startStack, test } from './support';
import { resourceKinds } from './support/aws-entries';
import { formField, openSelect } from './support/form-choices';
import { ACTION } from './support/frame';
import {
  button,
  confirmField,
  dateText,
  dialogOf,
  expectSuccess,
  open,
  selectRow,
  tableOf,
  ZONE,
} from './services/ecr/ecr';
import { ECR_HOST, rules } from './services/ecr/rule-fixtures';
import { chooseArn, PATH, PREFIX, ruleRow, TITLE } from './services/ecr/rule-screen';

test.use({ timezoneId: ZONE.timeZone });

test('studio.ecr-rules-list-external', async ({ ctx, page }) => {
  const g = rules(ctx, (await startStack(ctx)).emulatorPort);
  const key = g.prefix + '/';
  const direct = await g.make(key, ECR_HOST, await g.references());
  await page.goto('/aws/ecr');
  await resourceKinds(page).getByRole('link', { name: TITLE, exact: true }).click(ACTION);
  expect(await ruleRow(page, key)).toMatchObject({
    [PREFIX]: direct.ecrRepositoryPrefix,
    'Upstream registry URL': direct.upstreamRegistryUrl,
    'Created at': dateText(direct.createdAt),
    'Upstream repository prefix': direct.upstreamRepositoryPrefix,
    'Credential ARN': direct.credentialArn,
    'Custom role ARN': direct.customRoleArn,
  });
});

test('studio.ecr-rules-create', async ({ ctx, page }) => {
  const g = rules(ctx, (await startStack(ctx)).emulatorPort);
  const key = g.own(g.prefix);
  const refs = await g.references();
  expect(await g.lookup(key)).toBeUndefined();
  await open(page, PATH, TITLE);
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Create pull through cache rule', exact: true }).first().click(ACTION);
  await main.getByRole('textbox', { name: PREFIX, exact: true }).fill(key);
  await main.getByRole('textbox', { name: 'Upstream registry URL', exact: true }).fill(ECR_HOST);
  await (await openSelect(formField(main, 'Upstream registry - optional'))).choose('ecr');
  await main
    .getByRole('textbox', { name: 'Upstream repository prefix - optional', exact: true })
    .fill(refs.upstreamRepositoryPrefix);
  await chooseArn(main, 'Credential ARN - optional', refs.credentialArn);
  await chooseArn(main, 'Custom role ARN - optional', refs.customRoleArn);
  await button(main, 'Create rule').click(ACTION);
  await expectSuccess(page, `Rule ${key} created.`);
  expect(await ruleRow(page, key)).toMatchObject({
    [PREFIX]: key,
    'Upstream registry URL': ECR_HOST,
    'Upstream repository prefix': refs.upstreamRepositoryPrefix,
    'Credential ARN': refs.credentialArn,
    'Custom role ARN': refs.customRoleArn,
  });
  expect(await g.read(key)).toMatchObject({ ecrRepositoryPrefix: key, upstreamRegistryUrl: ECR_HOST, ...refs });
});

test('studio.ecr-rules-edit', async ({ ctx, page }) => {
  const g = rules(ctx, (await startStack(ctx)).emulatorPort);
  const key = g.prefix;
  const before = await g.make(key, ECR_HOST, { customRoleArn: await g.role() });
  const replacement = await g.role();
  await open(page, PATH, TITLE);
  expect(await ruleRow(page, key)).toMatchObject({ 'Custom role ARN': before.customRoleArn });
  const table = tableOf(page.getByRole('main'), TITLE);
  await selectRow(table, PREFIX, key);
  await button(table, 'Edit').click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog.header).toHaveText('Edit pull through cache rule');
  await chooseArn(dialog.content, 'Custom role ARN', replacement);
  await dialog.action('Save changes').click(ACTION);
  await expect(dialog.modal).toBeHidden();
  await expectSuccess(page, `Rule ${key} updated.`);
  expect(await ruleRow(page, key)).toMatchObject({ 'Custom role ARN': replacement });
  expect(await g.read(key)).toMatchObject({
    ecrRepositoryPrefix: key,
    upstreamRegistryUrl: before.upstreamRegistryUrl,
    customRoleArn: replacement,
  });
});

test('studio.ecr-rules-delete', async ({ ctx, page }) => {
  const g = rules(ctx, (await startStack(ctx)).emulatorPort);
  const key = g.prefix + '/';
  const refs = await g.references();
  await g.make(key, ECR_HOST, refs);
  await open(page, PATH, TITLE);
  expect(await ruleRow(page, key)).toBeDefined();
  const table = tableOf(page.getByRole('main'), TITLE);
  await selectRow(table, PREFIX, key);
  await button(table, 'Delete').click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog.header).toHaveText('Delete pull through cache rule?');
  await confirmField(page, PREFIX).fill(key);
  await dialog.action('Delete rule').click(ACTION);
  await expect(dialog.modal).toBeHidden();
  await expectSuccess(page, `Rule ${key} deleted.`);
  expect(await ruleRow(page, key)).toBeUndefined();
  expect(await g.lookup(key)).toBeUndefined();
  expect((await g.iam.getRole({ RoleName: g.roles[0]! })).Role?.Arn).toBe(refs.customRoleArn);
  expect((await g.secrets.describeSecret({ SecretId: refs.credentialArn })).ARN).toBe(refs.credentialArn);
});
