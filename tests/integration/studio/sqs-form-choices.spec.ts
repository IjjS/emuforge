// SQS's "Create queue" choosing from what the emulator holds (test-criteria.md, issue 681, "Integration —
// studio.sqs-create-queue-with-what-was-chosen"): the KMS key, the dead-letter queue of the queue's own type whose
// redrive allow policy lets it be one, the maximum message size and a tag.
//
// The check makes a KMS key, which the API cannot delete at once, so it runs on an emulator of its own. Options are
// found by value (`support/form-choices.ts`). What the emulator holds afterwards is read directly. Words, direct calls
// and readers: `services/sqs/sqs.ts`.

import { expect, startStack, test } from './support';
import { addTag, makeKey, openSelect } from './support/form-choices';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  attributesDirect,
  chooseDeadLetter,
  CREATE_QUEUE,
  CREATE_QUEUE_PATH,
  createScreen,
  ENCRYPTION,
  expectDeadLetterChoices,
  KMS_KEY,
  open,
  queuePath,
  queueUrlDirect,
  sqsOk,
  SqsSeeded,
  valueOf,
} from './services/sqs/sqs';

test('studio.sqs-create-queue-with-what-was-chosen', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'c-chosen');
  const seeded = new SqsSeeded(ctx, port, p);
  const key = await makeKey(ctx, port, { alias: `alias/${p}-key` });
  const dead = await seeded.queue(`${p}-dead.fifo`, { FifoQueue: 'true' });
  await seeded.queue(`${p}-plain`);
  await seeded.queue(`${p}-closed.fifo`, {
    FifoQueue: 'true',
    RedriveAllowPolicy: JSON.stringify({ redrivePermission: 'denyAll' }),
  });
  const name = `${p}-orders.fifo`;
  const s = createScreen(page);

  await lines.line(
    'On Create queue: a name ending `.fifo`, Type FIFO, maximum message size 2048, Encryption "KMS key" and the key chosen by its ARN, the dead-letter queue on → its list offers `dead.fifo` and neither `plain` nor `closed.fifo`; choose `dead.fifo`, add the tag `team` = `core`, create → the queue\'s page opens and its details show the key under "Encryption"; the emulator reports the queue with `MaximumMessageSize` 2048, `KmsMasterKeyId` the key\'s ARN, a `RedrivePolicy` naming `dead.fifo`\'s ARN, and the tag `team` = `core`',
    async () => {
      await open(page, CREATE_QUEUE_PATH, CREATE_QUEUE);
      await s.name.fill(name, ACTION);
      await s.type('FIFO').check(ACTION);
      await s.maxSize.fill('2048', ACTION);
      await s.encryption(KMS_KEY).check(ACTION);
      await (await openSelect(s.key)).choose(key.arn);
      await s.deadLetterOn.check(ACTION);
      // Under the check's prefix the emulator holds `dead.fifo`, `plain` and `closed.fifo`: only the first is offered.
      await expectDeadLetterChoices(page, p, [dead]);
      await chooseDeadLetter(page, dead);
      await s.maxReceives.fill('3', ACTION);
      await addTag(s.main, 'team', 'core');
      await answered(page, 'CreateQueue', () => s.submit.click(ACTION));
      await expect(page).toHaveURL(addressOf(queuePath(name)), { timeout: 15_000 });
      await expect
        .poll(() => valueOf(page.getByRole('main'), ENCRYPTION), {
          message: `"${ENCRYPTION}" shows the key's ARN`,
          timeout: 15_000,
        })
        .toContain(key.arn);

      const url = await queueUrlDirect(ctx, port, name);
      expect(url, "the queue's URL, directly").not.toBeNull();
      const attributes = await attributesDirect(ctx, port, url as string);
      const policy = JSON.parse(attributes.RedrivePolicy ?? '{}') as Record<string, unknown>;
      expect(
        [attributes.MaximumMessageSize, attributes.KmsMasterKeyId, policy.deadLetterTargetArn],
        "MaximumMessageSize, KmsMasterKeyId and the redrive policy's dead-letter ARN, directly",
      ).toEqual(['2048', key.arn, dead.arn]);
      const tags = await sqsOk(ctx, port, 'ListQueueTags', { QueueUrl: url as string });
      expect(tags.json.Tags, "the queue's tags, directly").toEqual({ team: 'core' });
    },
  );

  lines.end();
});
