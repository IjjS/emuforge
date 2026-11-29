// The forms of KMS choosing from what the emulator holds (test-criteria.md, issue 679, "Integration —
// studio.kms-create-key-of-a-chosen-kind" and "Integration — studio.kms-alias-and-grant-choose-from-the-emulator"):
// the kind of a new key, the target of an alias, and the principals and operations of a grant.
//
// KMS has no immediate delete of a key, so each check runs on an emulator of its own (`services/kms/fixture.ts`).
// Options are found by value (`support/form-choices.ts`); a described option's text is asserted on the option found.

import type { Locator } from '@playwright/test';

import { EnvError, expect, test, type Ctx } from './support';
import { directIam } from './support/aws-clients-general';
import {
  addTag,
  formField,
  makeKey,
  openMultiselect,
  openSelect,
  triggerOf,
  type MadeKey,
  type OpenList,
} from './support/form-choices';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import { fixture } from './services/kms/fixture';
import { button, content, footer, list, openModal, openTab, submit } from './services/kms/screen';

const PENDING_DELETION_NO_ALIAS = 'A key pending deletion cannot take an alias.';
const NO_GRANT_ON_THIS_KEY = 'A disabled key or a key pending deletion cannot take a grant.';

/** A role or a user made with a direct IAM call; its ARN. */
async function principal(ctx: Ctx, port: number, kind: 'role' | 'user', name: string): Promise<string> {
  const params: Record<string, string> =
    kind === 'role'
      ? {
          RoleName: name,
          AssumeRolePolicyDocument: JSON.stringify({
            Version: '2012-10-17',
            Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
          }),
        }
      : { UserName: name };
  const action = kind === 'role' ? 'CreateRole' : 'CreateUser';
  const answer = await directIam(ctx, port, action, params);
  if ('error' in answer) throw new EnvError(`direct ${action}: ${answer.error}`);
  if (answer.status !== 200) throw new EnvError(`direct ${action} answered ${String(answer.status)}`);
  const arn = /<Arn>([^<]+)<\/Arn>/.exec(answer.body)?.[1];
  if (arn === undefined) throw new EnvError(`direct ${action} gave no ARN`);
  return arn;
}

/**
 * The principals' field reads the roles first and the users as its next page, read when "Load more" at the list's
 * end is pressed (`components/choice-select.tsx`): pressed until the option of `value` is there.
 */
async function loadUntil(field: Locator, list: OpenList, value: string): Promise<void> {
  await expect
    .poll(
      async () => {
        if ((await list.option(value).count()) > 0) return true;
        const more = field.getByRole('button', { name: 'Load more' });
        if ((await more.count()) > 0) await more.click(ACTION);
        return false;
      },
      { message: `the option ${value} after "Load more"`, timeout: 30_000 },
    )
    .toBe(true);
}

/** The disabled reason a Cloudscape button gives, read as its accessible description. */
async function expectUnavailable(action: Locator, reason: string): Promise<void> {
  await expect(action, 'the action').toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await expect(action, 'the reason of the action').toHaveAccessibleDescription(reason);
}

test('studio.kms-create-key-of-a-chosen-kind', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const f = await fixture(ctx);
  const lines = new Lines(ctx);
  const main = page.getByRole('main');
  const create = `${list}/keys/create`;

  await lines.line(
    'Open create key, choose spec `RSA_2048` → usage offers encrypt and sign, each with its algorithms; choose sign, tick multi-Region, add tag `team`=`a`, describe, create → the key page; the emulator reports `RSA_2048`, `SIGN_VERIFY`, `MultiRegion` true, an id that starts `mrk-`, the description and the tag',
    async () => {
      await page.goto(create);
      await (await openSelect(formField(main, 'Key spec'))).choose('RSA_2048');
      const usages = await openSelect(formField(main, 'Key usage'));
      await usages.expectOption('ENCRYPT_DECRYPT', 'RSAES_OAEP_SHA_256');
      await usages.expectOption('SIGN_VERIFY', 'RSASSA_PSS_SHA_256');
      await usages.choose('SIGN_VERIFY');
      await main.getByRole('checkbox', { name: 'Multi-Region key' }).check(ACTION);
      await addTag(main, 'team', 'a');
      await formField(main, 'Description - optional').getByRole('textbox').fill(`${f.prefix} signing`, ACTION);
      await button(main, 'Create key').click(ACTION);
      await expect(page).toHaveURL(new RegExp(`${list}/keys/mrk-[0-9a-f]+$`), { timeout: 30_000 });
      const id = decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1) ?? '');
      const metadata = (await f.kms.describeKey({ KeyId: id })).KeyMetadata;
      expect(
        [metadata?.KeySpec, metadata?.KeyUsage, metadata?.MultiRegion, metadata?.KeyId?.startsWith('mrk-'), metadata?.Description],
        'the key, directly',
      ).toEqual(['RSA_2048', 'SIGN_VERIFY', true, true, `${f.prefix} signing`]);
      const tags = (await f.kms.listResourceTags({ KeyId: id })).Tags ?? [];
      expect(tags.map((tag) => [tag.TagKey, tag.TagValue]), "the key's tags, directly").toEqual([['team', 'a']]);
    },
  );

  await lines.line('Choose `HMAC_256` → the usage is `GENERATE_VERIFY_MAC` and nothing else is offered', async () => {
    await page.goto(create);
    await (await openSelect(formField(main, 'Key spec'))).choose('HMAC_256');
    await expect(triggerOf(formField(main, 'Key usage')), 'the usage').toContainText('GENERATE_VERIFY_MAC');
    const usages = await openSelect(formField(main, 'Key usage'));
    await usages.expectOption('GENERATE_VERIFY_MAC');
    await expect(usages.options(), 'the usages offered').toHaveCount(1);
    await usages.close();
  });

  lines.end();
});

test('studio.kms-alias-and-grant-choose-from-the-emulator', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const f = await fixture(ctx);
  const port = f.emulatorPort;
  const lines = new Lines(ctx);
  const alias = `alias/${f.prefix}-a`;
  const key = (make: Parameters<typeof makeKey>[2]): Promise<MadeKey> => makeKey(ctx, port, make);
  const a = await key({ alias, description: `${f.prefix} A` });
  const b = await key({ description: `${f.prefix} B` });
  const d = await key({ description: `${f.prefix} D`, disabled: true });
  const c = await key({ description: `${f.prefix} C`, spec: 'RSA_2048', usage: 'ENCRYPT_DECRYPT' });
  const e = await key({ description: `${f.prefix} E`, pendingDeletion: true });
  const s = await key({ description: `${f.prefix} S`, spec: 'RSA_2048', usage: 'SIGN_VERIFY' });
  // IAM names take 64 characters at most: the principals carry a prefix shorter than the check's.
  const names = checkPrefix(ctx, 'grant');
  const role = await principal(ctx, port, 'role', `${names}-role`);
  const user = await principal(ctx, port, 'user', `${names}-user`);
  const account = a.arn.split(':')[4] ?? '';

  await lines.line(
    'On A\'s page, reassign `alias/<p>-a` → B and D are offered, D described with its state `Disabled`; C, E and A are not offered. Choose D → the emulator\'s `ListAliases` gives `alias/<p>-a` to D',
    async () => {
      await openTab(page, a.id, 'Labels');
      await openModal(page, 'Reassign alias ' + alias, 'Reassign alias');
      const targets = await openSelect(formField(content(page), 'Target key'));
      await targets.expectOption(b.arn);
      await targets.expectOption(d.arn, 'Disabled');
      await targets.expectNone(c.arn, e.arn, a.arn);
      await targets.choose(d.arn);
      await submit(page, 'Reassign alias', 'Alias reassigned.');
      const listed = (await f.kms.listAliases({})).Aliases?.find((entry) => entry.AliasName === alias);
      expect(listed?.TargetKeyId, "the alias's key, directly").toBe(d.id);
    },
  );

  await lines.line(
    'On E\'s page → "Create alias" is unavailable with "A key pending deletion cannot take an alias."; on D\'s page "Create grant" is unavailable with "A disabled key or a key pending deletion cannot take a grant."',
    async () => {
      await openTab(page, e.id, 'Labels');
      await expectUnavailable(button(page.getByRole('main'), 'Create alias'), PENDING_DELETION_NO_ALIAS);
      await openTab(page, d.id, 'Access');
      await expectUnavailable(button(page.getByRole('main'), 'Create grant'), NO_GRANT_ON_THIS_KEY);
    },
  );

  await lines.line(
    'On S\'s page, create grant → the grantee offers "This account", the role and the user; operations offer Sign, Verify, GetPublicKey, CreateGrant, RetireGrant, DescribeKey and not Decrypt; choose the role, retiring principal the user, Sign and Verify, name `<p>-g`, create → the emulator\'s `ListGrants` of S has that grant with that grantee, retiring principal, operations and name',
    async () => {
      await openTab(page, s.id, 'Access');
      await openModal(page, 'Create grant');
      const dialog = content(page);
      const granteeField = formField(dialog, 'Grantee principal');
      const grantees = await openSelect(granteeField);
      await grantees.expectOption(`arn:aws:iam::${account}:root`, 'This account');
      await grantees.expectOption(role, `${names}-role`);
      await loadUntil(granteeField, grantees, user);
      await grantees.expectOption(user, `${names}-user`);
      await grantees.choose(role);
      const retiringField = formField(dialog, 'Retiring principal - optional');
      const retiring = await openSelect(retiringField);
      await loadUntil(retiringField, retiring, user);
      await retiring.choose(user);
      const operations = await openMultiselect(formField(dialog, 'Allowed operations'));
      for (const operation of ['Sign', 'Verify', 'GetPublicKey', 'CreateGrant', 'RetireGrant', 'DescribeKey'])
        await operations.expectOption(operation);
      await operations.expectNone('Decrypt');
      await operations.choose('Sign');
      await operations.choose('Verify');
      await operations.close();
      await formField(dialog, 'Grant name - optional').getByRole('textbox').fill(`${f.prefix}-g`, ACTION);
      await submit(page, 'Create grant', 'Grant created.');
      const grant = ((await f.kms.listGrants({ KeyId: s.id })).Grants ?? []).find((each) => each.Name === `${f.prefix}-g`);
      expect(
        [grant?.GranteePrincipal, grant?.RetiringPrincipal, [...(grant?.Operations ?? [])].sort(), grant?.Name],
        'the grant, directly',
      ).toEqual([role, user, ['Sign', 'Verify'], `${f.prefix}-g`]);
    },
  );

  await lines.line('A role made outside while the dialog is open → offered at the next opening of the grantee field', async () => {
    await openTab(page, s.id, 'Access');
    await openModal(page, 'Create grant');
    const grantee = formField(content(page), 'Grantee principal');
    const first = await openSelect(grantee);
    await first.expectOption(role);
    await first.close();
    const later = await principal(ctx, port, 'role', `${names}-later`);
    const again = await openSelect(grantee);
    await again.expectOption(later, `${names}-later`);
    await again.close();
    await button(footer(page), 'Cancel').click(ACTION);
  });

  lines.end();
});
