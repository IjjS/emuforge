import { EnvError, expect, test } from './support';
import { directIam } from './support/aws-clients-general';
import { formField, openSelect } from './support/form-choices';
import { SEOUL } from './support/service-screens';
import { fixture } from './services/kms/fixture';
import { button, content, dateText, field, flash, footer, openModal, openTab, expectEmptyTable, expectTableRows, rotationHistoryView, submit, ui } from './services/kms/screen';

test.use({ timezoneId: SEOUL.timeZone });

test('studio.kms-manage-aliases', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const first = await f.seed('source');
  const second = await f.seed('target');
  const alias = 'alias/' + f.prefix;
  const directAlias = async () => (await f.kms.listAliases({})).Aliases!.find(entry => entry.AliasName === alias);
  await openTab(page, first, 'Labels');
  await openModal(page, 'Create alias');
  await field(page, 'Alias name').fill(alias);
  await submit(page, 'Create alias', 'Alias created.');
  expect(await directAlias()).toMatchObject({ AliasName: alias, TargetKeyId: first });
  await expectTableRows(page, 'Aliases', [1], [[alias]]);
  await openModal(page, 'Reassign alias ' + alias, 'Reassign alias');
  const secondArn = (await f.kms.describeKey({ KeyId: second })).KeyMetadata!.Arn!;
  await (await openSelect(formField(content(page), 'Target key'))).choose(secondArn);
  await submit(page, 'Reassign alias', 'Alias reassigned.');
  expect(await directAlias()).toMatchObject({ AliasName: alias, TargetKeyId: second });
  await expectEmptyTable(page, 'Aliases', 'No aliases');
  await openTab(page, second, 'Labels');
  await expectTableRows(page, 'Aliases', [1], [[alias]]);
  await openModal(page, 'Delete alias ' + alias, 'Delete alias');
  await content(page).getByRole('textbox').fill('delete');
  await submit(page, 'Delete alias', 'Alias deleted.');
  expect(await directAlias()).toBeUndefined();
  await expectEmptyTable(page, 'Aliases', 'No aliases');
});

test('studio.kms-alias-refused', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const original = await f.seed('original');
  const other = await f.seed('other');
  const alias = 'alias/' + f.prefix;
  await f.kms.createAlias({ AliasName: alias, TargetKeyId: original });
  await openTab(page, other, 'Labels');
  await openModal(page, 'Create alias');
  await field(page, 'Alias name').fill(alias);
  await button(footer(page), 'Create alias').click();
  await expect(content(page).getByRole('alert')).toContainText(/already exist/i);
  expect((await f.kms.listAliases({})).Aliases!.find(entry => entry.AliasName === alias)?.TargetKeyId).toBe(original);
});

test('studio.kms-manage-tags', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const id = await f.seed('tags');
  const name = f.prefix;
  const directTag = async () => (await f.kms.listResourceTags({ KeyId: id })).Tags!.find(t => t.TagKey === name);
  await openTab(page, id, 'Labels');
  await openModal(page, 'Add tag');
  await field(page, 'Tag name').fill(name);
  await field(page, 'Value').fill('original');
  await submit(page, 'Add tag', 'Tag added.');
  const original = await directTag();
  expect(original).toEqual({ TagKey: name, TagValue: 'original' });
  await expectTableRows(page, 'Tags', [1, 2], [[original!.TagKey!, original!.TagValue!]]);
  await openModal(page, 'Edit tag ' + name, 'Edit tag');
  await field(page, 'Value').fill('updated');
  await submit(page, 'Save tag', 'Tag updated.');
  const updated = await directTag();
  expect(updated).toEqual({ TagKey: name, TagValue: 'updated' });
  await expectTableRows(page, 'Tags', [1, 2], [[updated!.TagKey!, updated!.TagValue!]]);
  await openModal(page, 'Remove tag ' + name, 'Remove tag');
  await content(page).getByRole('textbox').fill('remove');
  await submit(page, 'Remove tag', 'Tag removed.');
  expect(await directTag()).toBeUndefined();
  await expectEmptyTable(page, 'Tags', 'No tags');
});

test('studio.kms-edit-policy', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const id = await f.seed('policy');
  const read = async () => JSON.parse((await f.kms.getKeyPolicy({ KeyId: id, PolicyName: 'default' })).Policy!);
  const policy = await read();
  await openTab(page, id, 'Access');
  await openModal(page, 'Edit key policy');
  const editor = field(page, 'Policy document');
  expect(JSON.parse(await editor.inputValue())).toEqual(policy);
  policy.Statement[0].Sid = 'IntegrationPolicyReadback';
  await editor.fill(JSON.stringify(policy));
  await submit(page, 'Save policy', 'Key policy saved.');
  expect(await read()).toEqual(policy);
  const shown = page.getByRole('tabpanel').locator('code');
  await expect.poll(async () => JSON.parse(await shown.innerText())).toEqual(policy);
});

test('studio.kms-manage-grants', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const id = await f.seed('grant');
  const role = await directIam(ctx, f.emulatorPort, 'CreateRole', {
    RoleName: f.prefix,
    AssumeRolePolicyDocument: JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
    }),
  });
  const principal = 'error' in role ? undefined : /<Arn>([^<]+)<\/Arn>/.exec(role.body)?.[1];
  if (principal === undefined) throw new EnvError('direct CreateRole gave no role ARN');
  const grants = async () => (await f.kms.listGrants({ KeyId: id })).Grants!;
  await openTab(page, id, 'Access');
  await openModal(page, 'Create grant');
  await (await openSelect(formField(content(page), 'Grantee principal'))).choose(principal);
  const picker = ui.findModal().findContent().findMultiselect();
  await page.locator(picker.findTrigger().toSelector()).click();
  await page.locator(picker.findDropdown().findOptionByValue('Encrypt').toSelector()).click();
  await page.keyboard.press('Escape');
  await submit(page, 'Create grant', 'Grant created.');
  const grant = (await grants()).find(g => g.GranteePrincipal === principal)!;
  expect(grant.Operations).toEqual(['Encrypt']);
  await expectTableRows(page, 'Grants', [1, 2, 3], [[grant.GranteePrincipal!, grant.Operations![0]!, grant.GrantId!]]);
  await openModal(page, 'Revoke grant ' + grant.GrantId!, 'Revoke grant');
  await content(page).getByRole('textbox').fill('revoke');
  await submit(page, 'Revoke grant', 'Grant revoked.');
  expect((await grants()).map(g => g.GrantId)).not.toContain(grant.GrantId);
  await expectEmptyTable(page, 'Grants', 'No grants');
});

test('studio.kms-rotate-key', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const id = await f.seed('rotation');
  // Rotated once directly first: the emulator lists a key's rotations from its second on-demand rotation on, so the
  // history compared after "Rotate now" holds a row. Both rotations are asked on demand: the label is the outcome asked.
  await f.kms.rotateKeyOnDemand({ KeyId: id });
  const settings = () => f.kms.getKeyRotationStatus({ KeyId: id });
  const history = () => f.kms.listKeyRotations({ KeyId: id });
  await openTab(page, id, 'Rotation');
  const panel = page.getByRole('tabpanel', { name: 'Rotation' });
  async function verify(enabled: boolean, atLeast = 0) {
    const status = await settings();
    expect(status.KeyRotationEnabled).toBe(enabled);
    const pairs = ui.findKeyValuePairs().findItems();
    const values = [
      ['Automatic rotation', enabled ? 'Enabled' : 'Disabled'],
      ['Rotation period', status.RotationPeriodInDays === undefined ? '–' : status.RotationPeriodInDays + ' days'],
      ['Next rotation date', status.NextRotationDate === undefined ? '–' : dateText(status.NextRotationDate)],
    ];
    for (const [i, [label, value]] of values.entries()) {
      const pair = pairs.get(i + 1);
      await expect(panel.locator(pair.findLabel().toSelector().replace(/^body /, ''))).toHaveText(label!);
      await expect(panel.locator(pair.findValue().toSelector().replace(/^body /, ''))).toHaveText(value!);
    }
    await expect.poll(async () => {
      const records = (await history()).Rotations ?? [];
      if (records.length < atLeast) return { rows: records.length, atLeast };
      const entries = records.map(entry => [dateText(entry.RotationDate!), 'On-demand']);
      const expected = { entries, empty: entries.length ? [] : ['No completed rotations'] };
      const shown = await rotationHistoryView(page);
      return JSON.stringify(shown) === JSON.stringify(expected) ? 'matched' : { shown, expected };
    }, { timeout: 10_000, message: 'Settled Rotation history matches a fresh direct ListKeyRotations read' }).toBe('matched');
  }
  await verify(false);
  await button(page, 'Enable automatic rotation').click();
  await flash(page, 'Automatic rotation enabled.');
  await verify(true);
  const readAfterRotation = async () => {
    const rotation = await page.waitForResponse(response => response.request().headers()['x-amz-target']?.endsWith('.RotateKeyOnDemand') === true);
    expect(rotation.ok()).toBe(true);
    expect(rotation.request().postDataJSON()).toMatchObject({ KeyId: id });
    const read = await page.waitForRequest(request =>
      request.headers()['x-amz-target']?.endsWith('.ListKeyRotations') === true && request.postDataJSON().KeyId === id);
    const response = await read.response();
    expect(response?.ok()).toBe(true);
    await response!.finished();
  };
  await Promise.all([readAfterRotation(), button(page, 'Rotate now').click()]);
  await flash(page, 'On-demand rotation requested.');
  await verify(true, 1);
  await button(page, 'Disable automatic rotation').click();
  await flash(page, 'Automatic rotation disabled.');
  await verify(false);
});
