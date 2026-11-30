// The forms of Secrets Manager choosing from what the emulator holds (test-criteria.md, issue 679, "Integration —
// studio.secretsmanager-forms-choose-key-function-and-region"): the key of a new secret and of a key change, the
// rotation function and schedule, the replica's Region, and the resource policy's "Block public policy".
//
// The check makes KMS keys, which the API cannot delete at once, so it runs on an emulator of its own. Options are
// found by value (`support/form-choices.ts`); a described option's text is asserted on the option found. A refusal is
// asserted by the code and message a direct call of the same request gets.

import { expect, test } from './support';
import { EnvError } from './support/check';
import { addTag, formField, makeKey, openSelect, triggerOf } from './support/form-choices';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { fixture, rotationFunction, WEST } from './services/secretsmanager/fixture';
import { button, detail, listPath, modal, openSection, submit, success, textbox } from './services/secretsmanager/screen';

const PUBLIC_POLICY = JSON.stringify({
  Version: '2012-10-17',
  Statement: [{ Effect: 'Allow', Principal: '*', Action: 'secretsmanager:GetSecretValue', Resource: '*' }],
});

test('studio.secretsmanager-forms-choose-key-function-and-region', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const f = await fixture(ctx, true);
  const port = f.emulatorPort;
  const lines = new Lines(ctx);
  const main = page.getByRole('main');
  const k = await makeKey(ctx, port, { alias: `alias/${f.name.split('/')[0]}-k` });
  const r = await makeKey(ctx, port, { spec: 'RSA_2048', usage: 'ENCRYPT_DECRYPT', description: 'R' });
  const fn = await rotationFunction(ctx, port, true);
  let stored = false;

  await lines.line(
    'Store a new secret: the key field offers K and not R, "Default key" first; choose K, tag `team`=`a`, store → the emulator reports K as the secret\'s key and the tag',
    async () => {
      await page.goto(listPath + '/create');
      await textbox(page, 'Secret name').fill(f.name, ACTION);
      await textbox(page, 'Secret value').fill('stored text', ACTION);
      const keys = await openSelect(formField(main, 'KMS key'));
      await keys.expectOption(k.arn, `alias/${f.name.split('/')[0]}-k`);
      await keys.expectOption('', 'Default key');
      await expect(keys.options().first(), 'the first key option').toContainText('Default key');
      await keys.expectNone(r.arn);
      await keys.choose(k.arn);
      await addTag(main, 'team', 'a');
      await button(page, 'Store a secret').click(ACTION);
      await expect(page).toHaveURL(
        (url) => url.pathname === listPath + '/detail' && url.searchParams.get('name') === f.name,
        { timeout: 30_000 },
      );
      stored = true;
      const described = await f.describe();
      expect([described.KmsKeyId, described.Tags], 'the secret, directly').toEqual([k.arn, [{ Key: 'team', Value: 'a' }]]);
    },
  );
  if (!stored) await f.seed({ KmsKeyId: k.arn });

  await lines.line(
    'Change its key to "Default key" → the emulator reports the key it reports for a secret set to the default key directly',
    async () => {
      // What the emulator reports for the default key is read from it: a second secret, made with K and set back directly.
      const other = `${f.name}-direct`;
      await f.client.createSecret({ Name: other, SecretString: 'fixture text', KmsKeyId: k.arn });
      await f.client.updateSecret({ SecretId: other, KmsKeyId: '' });
      const direct = (await f.client.describeSecret({ SecretId: other })).KmsKeyId;
      if (direct === k.arn) throw new EnvError('a direct UpdateSecret with an empty KmsKeyId left the key K');
      await detail(page, f.name);
      await button(page, 'Change encryption key').click(ACTION);
      const keys = await openSelect(formField(modal(page), 'KMS key'));
      await keys.choose('');
      await expect(triggerOf(formField(modal(page), 'KMS key')), '"Default key" chosen').toContainText('Default key');
      await submit(page, 'Save changes');
      expect((await f.describe()).KmsKeyId, "the secret's key, directly").toBe(direct);
    },
  );

  await lines.line(
    'Configure rotation: choose the function, the schedule expression `rate(10 days)`, window `3h`, save → the emulator reports that function, `ScheduleExpression` `rate(10 days)` and `Duration` `3h`',
    async () => {
      await detail(page, f.name);
      await button(page, 'Configure rotation').click(ACTION);
      const dialog = modal(page);
      await (await openSelect(formField(dialog, 'Rotation function'))).choose(fn);
      await formField(dialog, 'Schedule').getByRole('radio', { name: 'Schedule expression' }).check(ACTION);
      await formField(dialog, 'Schedule expression').getByRole('textbox').fill('rate(10 days)', ACTION);
      await formField(dialog, 'Rotation window - optional').getByRole('textbox').fill('3h', ACTION);
      await button(dialog, 'Save schedule').click(ACTION);
      await expect(success(page)).toContainText('Rotation schedule saved.', { timeout: 30_000 });
      const described = await f.describe();
      expect(
        [described.RotationLambdaARN, described.RotationRules?.ScheduleExpression, described.RotationRules?.Duration],
        'the rotation, directly',
      ).toEqual([fn, 'rate(10 days)', '3h']);
    },
  );

  await lines.line(
    'Add a replica: the Region field does not offer us-east-1 and offers us-west-2 with its name; the key field is unavailable with "Choose a Region first" until a Region is chosen; choose us-west-2, add → the emulator reports a replica in us-west-2',
    async () => {
      await detail(page, f.name);
      await button(page, 'Add').click(ACTION);
      const dialog = modal(page);
      const replicaKey = formField(dialog, 'KMS key of the replica - optional');
      await expect(replicaKey, 'the key field before a Region').toContainText('Choose a Region first');
      await expect(replicaKey.getByRole('textbox'), 'the key field before a Region').toBeDisabled();
      const regions = await openSelect(formField(dialog, 'Replica Region'));
      await regions.expectOption(WEST, 'US West (Oregon)');
      await regions.expectNone('us-east-1');
      await regions.choose(WEST);
      await expect(replicaKey.getByRole('textbox'), 'the key field after a Region').toBeEnabled();
      await submit(page, 'Add replica');
      const regionsReported = ((await f.describe()).ReplicationStatus ?? []).map((replica) => replica.Region);
      expect(regionsReported, 'the replicas, directly').toEqual([WEST]);
    },
  );

  await lines.line(
    'Edit the resource policy with a policy whose principal is `*`, tick "Block public policy": Validate shows each check the emulator reports; save → the emulator\'s refusal is shown, code and message, and the emulator holds no policy; untick, save → the emulator holds it',
    async () => {
      const refusal = await f.client
        .putResourcePolicy({ SecretId: f.name, ResourcePolicy: PUBLIC_POLICY, BlockPublicPolicy: true })
        .then(
          () => undefined,
          (error: unknown) => error as Error,
        );
      // The code and the message are read from the emulator: the same request asked directly, which changes nothing.
      if (!refusal?.name) throw new EnvError('a direct PutResourcePolicy of the public policy with BlockPublicPolicy was not refused');
      const validation = await f.client.validateResourcePolicy({ SecretId: f.name, ResourcePolicy: PUBLIC_POLICY });
      const reported = validation.ValidationErrors ?? [];
      if (reported.length === 0) throw new EnvError('a direct ValidateResourcePolicy of the public policy reports no check');
      await detail(page, f.name);
      const section = await openSection(page, 'Resource policy');
      await button(section, 'Edit resource policy').click(ACTION);
      const dialog = modal(page);
      await textbox(dialog, 'Policy document').fill(PUBLIC_POLICY, ACTION);
      await dialog.getByRole('checkbox', { name: 'Block public policy' }).check(ACTION);
      await button(dialog, 'Validate policy').click(ACTION);
      for (const error of reported) {
        await expect(dialog, "a check name the emulator's validation reports").toContainText(error.CheckName ?? '', {
          timeout: 30_000,
        });
        await expect(dialog, 'and its message').toContainText(error.ErrorMessage ?? '');
      }
      await expect(button(dialog, 'Save policy'), 'Save after that validation').toBeEnabled();
      await button(dialog, 'Save policy').click(ACTION);
      await expect(dialog, 'the refusal shown').toContainText(`${refusal.name}: ${refusal.message}`, {
        timeout: 30_000,
      });
      expect((await f.client.getResourcePolicy({ SecretId: f.name })).ResourcePolicy, 'the policy, directly').toBe(
        undefined,
      );
      await dialog.getByRole('checkbox', { name: 'Block public policy' }).uncheck(ACTION);
      await expect(dialog.getByRole('checkbox', { name: 'Block public policy' }), 'the box').not.toBeChecked();
      // design.md M6: the box is sent at Save and only a changed text needs a new validation, so Save stays open.
      await expect(button(dialog, 'Save policy'), 'Save with the box off, the text unchanged').toBeEnabled();
      await submit(page, 'Save policy');
      const held = (await f.client.getResourcePolicy({ SecretId: f.name })).ResourcePolicy;
      expect(JSON.parse(held ?? 'null'), 'the policy, directly').toEqual(JSON.parse(PUBLIC_POLICY));
    },
  );

  lines.end();
});
