// CloudWatch Logs' "Create log group" choosing a KMS key the emulator holds (test-criteria.md, issue 681,
// "Integration — studio.logs-create-group-with-a-key"): a key the Logs service may not use is refused by the emulator
// and the form keeps what was entered; a key whose policy lets the Logs service use it is taken.
//
// The check makes KMS keys, which the API cannot delete at once, so it runs on an emulator of its own. Options are
// found by value (`support/form-choices.ts`). The refusal's code is the one a direct `CreateLogGroup` of the same
// request gets, read at run time. What the emulator holds afterwards is read directly. Words, direct calls and
// readers: `services/logs/logs.ts`.

import { EnvError, expect, startStack, test } from './support';
import { directKms } from './support/aws-clients-general';
import { expectPairs } from './support/aws-entries';
import { addTag, makeKey, openSelect, triggerOf } from './support/form-choices';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  chooseOption,
  CREATE_LOG_GROUP,
  CREATE_LOG_GROUP_PATH,
  createScreen,
  expectFlash,
  groupPath,
  groupsNamedDirect,
  logs,
  LogsSeeded,
  open,
  selectOf,
  tagsDirect,
} from './services/logs/logs';

/** The default statement of a key policy and one that lets the Logs service of the emulator's Region use the key. */
const LOGS_KEY_POLICY = JSON.stringify({
  Version: '2012-10-17',
  Statement: [
    { Sid: 'root', Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::000000000000:root' }, Action: 'kms:*', Resource: '*' },
    {
      Sid: 'logs',
      Effect: 'Allow',
      Principal: { Service: 'logs.us-east-1.amazonaws.com' },
      Action: ['kms:Encrypt*', 'kms:Decrypt*', 'kms:ReEncrypt*', 'kms:GenerateDataKey*', 'kms:Describe*'],
      Resource: '*',
    },
  ],
});

test('studio.logs-create-group-with-a-key', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'lg-key');
  new LogsSeeded(ctx, port, p);
  const first = await makeKey(ctx, port, { alias: `alias/${p}-logs` });
  const policy = await directKms(ctx, port, 'PutKeyPolicy', {
    KeyId: first.id,
    PolicyName: 'default',
    Policy: LOGS_KEY_POLICY,
  });
  if ('error' in policy) throw new EnvError(`direct PutKeyPolicy: ${policy.error}`);
  if (policy.status !== 200) throw new EnvError(`direct PutKeyPolicy answered ${String(policy.status)}`);
  const secondAlias = `alias/${p}-plain`;
  const second = await makeKey(ctx, port, { alias: secondAlias });
  const name = `${p}/keyed`;
  const s = createScreen(page);

  await lines.line(
    'On Create log group: a name, Log class Essentials, "KMS key" the second key, create → the form shows that the create failed with the code a direct `CreateLogGroup` of the same request gets, keeps what was entered, and the emulator reports no group of that name',
    async () => {
      const direct = await logs(ctx, port, 'CreateLogGroup', {
        logGroupName: name,
        logGroupClass: 'ESSENTIALS',
        kmsKeyId: second.arn,
      });
      expect(direct.status, 'the direct CreateLogGroup with the second key is refused').not.toBe(200);
      expect(direct.type, 'the code of the direct refusal').not.toBeNull();

      await open(page, CREATE_LOG_GROUP_PATH, CREATE_LOG_GROUP);
      await s.name.fill(name, ACTION);
      await chooseOption(s.logClass, 'ESSENTIALS');
      await (await openSelect(s.kmsKey)).choose(second.arn);
      await answered(page, 'CreateLogGroup', () => s.submit.click(ACTION));

      await expectFlash(page, 'error', 'CreateLogGroup', direct.type as string);
      await expect(page, 'the form is still open').toHaveURL(addressOf(CREATE_LOG_GROUP_PATH));
      await expect(s.name, 'the name is still in the field').toHaveValue(name);
      await expect(selectOf(s.logClass), 'the class is still chosen').toContainText('Essentials');
      await expect(triggerOf(s.kmsKey), 'the key is still chosen').toContainText(secondAlias);
      expect(await groupsNamedDirect(ctx, port, name), 'no log group of that name, directly').toEqual([]);
    },
  );

  await lines.line(
    'Choose the first key in the same form, add the tag `team` = `core`, create → the group\'s page opens and its details show the key under "KMS key"; the emulator reports the group with class `ESSENTIALS`, `kmsKeyId` the first key\'s ARN, and the tag',
    async () => {
      await (await openSelect(s.kmsKey)).choose(first.arn);
      await addTag(s.main, 'team', 'core');
      await answered(page, 'CreateLogGroup', () => s.submit.click(ACTION));

      await expect(page, "the group's page, at its address").toHaveURL(addressOf(groupPath(name)), { timeout: 20_000 });
      await expect(heading(page, name), `the h1 "${name}"`).toBeVisible();
      await expectPairs(page, { 'KMS key': first.arn });

      const [group, ...others] = await groupsNamedDirect(ctx, port, name);
      expect(others, 'one log group of that name, directly').toEqual([]);
      expect(
        [group?.logGroupClass, group?.kmsKeyId],
        "the group's class and key, directly",
      ).toEqual(['ESSENTIALS', first.arn]);
      expect(await tagsDirect(ctx, port, name), "the group's tags, directly").toEqual({ team: 'core' });
    },
  );

  lines.end();
});
