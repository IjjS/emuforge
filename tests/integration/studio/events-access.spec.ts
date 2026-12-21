import { randomUUID } from 'node:crypto';
import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { waitFor } from './support/wait';
import { directLogs } from './support/aws-clients-general';
import { AccessSeed } from './services/events/access';
import {
  dialogOf,
  dialogContent,
  expectBusChosen,
  expectFlash,
  expectTargetIds,
  flashItems,
  open,
  pairsIn,
  rowsIn,
  rulePath,
  ruleScreen,
  SEND_EVENTS,
  SEND_EVENTS_PATH,
  sendScreen,
  withBus,
} from './services/events/events';

test('studio.events-allow-rule-targets-and-deliver', async ({ ctx, page }) => {
  const { emulatorPort } = await startStack(ctx);
  const a = await new AccessSeed(ctx, 'deliver', emulatorPort).rule();
  const q = await a.seed.queue(a.prefix);
  const topic = await a.seed.topic(a.prefix);
  const subscriber = await a.seed.queue(a.prefix + '-sub');
  await a.subscribe(topic, subscriber);
  const group = await a.group();
  const fn = await a.active(await a.createFunction('fn', true));
  const original = [
    { Id: 'function', Arn: fn.FunctionArn },
    { Id: 'log', Arn: group },
    { Id: 'queue', Arn: q.arn },
    { Id: 'topic', Arn: topic },
  ];
  const saved = await a.save(...original);
  expect(await a.targets()).toEqual(original);
  const owner = await a.topicPolicy(topic);
  const account = await a.policies();
  expect(await a.policies(group)).toEqual([]);
  expect(await a.queuePolicy(q)).toBeUndefined();
  expect(await a.functionPolicy(fn)).toBeUndefined();

  await open(page, rulePath(a.bus, a.ruleName), a.ruleName);
  await expectTargetIds(
    page,
    original.map((t) => t.Id),
  );
  for (const t of saved) {
    const rows = rowsIn(ruleScreen(page).targets);
    await rows.getByRole('button', { name: 'Check access for target ' + t.targetId, exact: true }).click(ACTION);
    const dialog = dialogOf(page);
    const content = dialogContent(dialog);
    await expect(content).toContainText('Permission needed');
    await expect
      .poll(() => pairsIn(content))
      .toMatchObject({
        'Target ID': t.targetId,
        [t.targetId === 'log' ? 'Target ARN' : 'Target ARN and resource']: t.targetArn,
        'Rule ARN (grant scope)': a.ruleArn,
      });
    await dialog.getByRole('button', { name: 'Allow EventBridge', exact: true }).click(ACTION);
    await expect(dialog).toHaveCount(0);
    await expectFlash(page, 'success', `EventBridge access confirmed for ${t.targetId}.`);
    expect(await a.targets()).toEqual(original);
  }

  await open(page, withBus(SEND_EVENTS_PATH, a.bus), SEND_EVENTS);
  await expectBusChosen(page, a.bus);
  const marker = randomUUID();
  const screen = sendScreen(page);
  await screen.source.fill(a.prefix, ACTION);
  await screen.detailType.fill('Order', ACTION);
  await screen.detail.fill(JSON.stringify({ marker }), ACTION);
  await screen.send.click(ACTION);
  await expect(flashItems(page, 'success')).toContainText(`The emulator accepted the event for ${a.bus}. Event ID`);

  const byId = (id: string) => saved.find((t) => t.targetId === id)!;
  await a.verifyGrant(byId('queue'), undefined, await a.queuePolicy(q), 'sqs:SendMessage');
  await a.verifyGrant(byId('topic'), owner, await a.topicPolicy(topic), 'sns:Publish');
  const policies = await a.policies(group);
  expect(policies).toHaveLength(1);
  expect(policies[0]!.resourceArn).toBe(group);
  expect(await a.policies()).toEqual(account);
  await a.verifyGrant(byId('log'), undefined, JSON.parse(policies[0]!.policyDocument), [
    'logs:CreateLogStream',
    'logs:PutLogEvents',
  ]);
  await a.verifyGrant(byId('function'), undefined, await a.functionPolicy(fn), 'lambda:InvokeFunction');
  expect(await a.targets()).toEqual(original);

  // ReceiveMessage consumes a message. Keep the matching body from the very first read that finds it.
  async function receive(QueueUrl: string) {
    const received = await waitFor(30000, async () => {
      const { Messages } = await a.sqs('ReceiveMessage', { QueueUrl, MaxNumberOfMessages: 10 });
      return Messages?.find((m: { Body: string }) => m.Body.includes(marker))?.Body;
    });
    expect(received, QueueUrl).toBeTruthy();
    return JSON.parse(received);
  }
  const event = await receive(q.url);
  expect(event).toMatchObject({
    id: expect.stringMatching(/\S/),
    source: a.prefix,
    'detail-type': 'Order',
    detail: { marker },
  });
  await expectFlash(page, 'success', `The emulator accepted the event for ${a.bus}. Event ID ${event.id}.`);
  const notification = await receive(subscriber.url);
  expect(notification).toMatchObject({ Type: 'Notification', TopicArn: topic });
  expect(JSON.parse(notification.Message)).toEqual(event);

  async function log(logGroupName: string) {
    const found = await waitFor(30000, async () => {
      const answer = await directLogs(ctx, emulatorPort, 'FilterLogEvents', { logGroupName });
      if ('error' in answer) throw Error(answer.error);
      if (answer.body.includes('ResourceNotFoundException') && answer.status >= 400) return undefined;
      expect(answer.status).toBe(200);
      return JSON.parse(answer.body).events.find((row: { message: string }) => row.message.includes(marker));
    });
    expect(found, logGroupName).toBeDefined();
    return found;
  }
  const entry = await log(a.prefix);
  expect(entry.logStreamName).toBe(a.ruleName);
  expect(JSON.parse(entry.message)).toEqual(event);
  const output = await log('/aws/lambda/' + fn.FunctionName);
  expect(output.message).toContain('DELIVERED ');
  expect(JSON.parse(output.message.split('DELIVERED ')[1])).toEqual(event);
  await a.finish();
});
