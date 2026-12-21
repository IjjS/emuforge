import { expect, startStack, test } from './support';
import { addTag } from './support/form-choices';
import { modalDialog, rowReading } from './support/service-screens';
import { given } from './services/ses/direct';
import {
  button,
  cell,
  choose,
  details,
  edit,
  follow,
  list,
  listedNames,
  next,
  success,
  table,
} from './services/ses/screen';

test('studio.ses-inspect-external-identities', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  await g.create(g.domain, { Tags: [{ Key: 'team', Value: 'outside' }] });
  const verified = await g.verified(g.address);
  const domain = await g.get(g.domain);
  const listed = (await g.client.listEmailIdentities({ PageSize: 25 })).EmailIdentities?.find(
    (row) => row.IdentityName === g.address,
  );
  if (!listed?.IdentityType || !listed.VerificationStatus || listed.SendingEnabled === undefined)
    throw new Error('Incomplete address row');
  await page.goto('/aws/ses');
  await page.getByRole('main').getByRole('link', { name: 'Email identities', exact: true }).click();
  const { row } = await rowReading(table(page), 1, g.address);
  const index = await row.evaluate((el) => (el as HTMLTableRowElement).sectionRowIndex + 1);
  await expect(cell(page, index, 2)).toHaveText(listed.IdentityType);
  await expect(cell(page, index, 3)).toHaveText(listed.VerificationStatus);
  await expect(cell(page, index, 4)).toHaveText(listed.SendingEnabled ? 'Yes' : 'No');
  await follow(page, g.address);
  await details(page, {
    Type: verified.IdentityType!,
    'Verification status': verified.VerificationStatus!,
    'Verified for sending': verified.VerifiedForSendingStatus ? 'Yes' : 'No',
  });
  await page.goto(list);
  await follow(page, g.domain);
  expect(domain.DkimAttributes?.Tokens?.length).toBeGreaterThan(0);
  await details(page, { 'DKIM tokens': domain.DkimAttributes!.Tokens!.join('\n') });
  expect(domain.Tags?.length).toBeGreaterThan(0);
  for (const [i, tag] of domain.Tags!.entries()) {
    await expect(cell(page, i + 1, 1)).toHaveText(tag.Key!);
    await expect(cell(page, i + 1, 2)).toHaveText(tag.Value!);
  }
  expect((await g.get(g.address)).IdentityType).toBe(verified.IdentityType);
  expect((await g.get(g.domain)).Tags).toEqual(domain.Tags);
});

test('studio.ses-create-domain', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  await g.makeSet();
  const name = g.track(g.domain);
  await page.goto(list);
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Create email identity', exact: true }).click();
  await main.getByRole('textbox', { name: 'Email address or domain' }).fill(name);
  await choose(main, 'Default configuration set', g.set);
  await choose(main, 'DKIM key length', 'RSA_2048_BIT');
  const tags = [
    { Key: 'team', Value: 'local' },
    { Key: 'source', Value: 'studio' },
  ];
  for (const tag of tags) await addTag(main, tag.Key, tag.Value);
  await button(main, 'Create').click();
  await success(page, 'Email identity ' + name + ' created.');
  await details(page, { Identity: name, 'Default configuration set': g.set, 'Next key length': 'RSA_2048_BIT' });
  const held = await g.get(name);
  expect(held.ConfigurationSetName).toBe(g.set);
  expect(held.Tags).toEqual(tags);
  expect(held.DkimAttributes?.NextSigningKeyLength).toBe('RSA_2048_BIT');
});

test('studio.ses-change-identity', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  await g.makeSet();
  await g.create();
  async function held(feedback: boolean, signing: boolean, set?: string) {
    const state = await g.get(g.domain);
    expect(state.FeedbackForwardingStatus).toBe(feedback);
    expect(state.DkimAttributes?.SigningEnabled).toBe(signing);
    expect(state.ConfigurationSetName).toBe(set);
  }
  await g.client.putEmailIdentityFeedbackAttributes({ EmailIdentity: g.domain, EmailForwardingEnabled: true });
  await g.client.putEmailIdentityDkimAttributes({ EmailIdentity: g.domain, SigningEnabled: true });
  await held(true, true);
  await page.goto(list);
  await follow(page, g.domain);
  await edit(page, g.domain, 'Feedback forwarding', 'false', 'Disabled');
  await held(false, true);
  await edit(page, g.domain, 'DKIM signing', 'false', 'Disabled');
  await held(false, false);
  await edit(page, g.domain, 'Default configuration set', g.set, g.set);
  await held(false, false, g.set);
  await edit(page, g.domain, 'Default configuration set', '', '-');
  await held(false, false);
});

test('studio.ses-delete-domain', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const child = g.prefix + '@' + g.domain;
  await g.create();
  await g.create(child);
  const before = await g.get(child);
  await page.goto(list);
  await follow(page, g.domain);
  await button(page, 'Delete email identity').click();
  const dialog = modalDialog(page);
  await expect(dialog).toHaveAccessibleName('Delete email identity');
  await dialog.getByRole('textbox', { name: 'To confirm, type “delete” in the field.' }).fill('delete');
  await button(dialog, 'Delete').click();
  await success(page, 'Email identity ' + g.domain + ' deleted.');
  await rowReading(table(page), 1, child);
  const names: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const current = await listedNames(page);
    names.push(...current);
    if (await next(page).isDisabled()) break;
    await next(page).click();
    await expect(cell(page, 1, 1)).not.toHaveText(current[0]!);
    if (i === 999) throw new Error('Identity pages did not end');
  }
  expect(names).toContain(child);
  expect(names).not.toContain(g.domain);
  await g.absent(g.domain);
  expect((await g.get(child)).IdentityType).toBe(before.IdentityType);
});
