import { expect, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import { api, base, direct, grant, redrive, query, refused, type Direct, type Target } from './services/sns/requests';

test('studio.sns-request-topic', async ({ ctx, studio: s }) => {
  const g = direct(ctx),
    a = await api(s);
  for (const [fifo, content] of [
    [false, false],
    [true, false],
    [true, true],
  ] as const) {
    const arn = await g.topic(fifo, content);
    await g.sub(arn, (await g.queue(fifo)).arn);
    if (!fifo) await g.sub(arn, g.name() + '@example.invalid', 'email');
    const d = await g.counts(arn);
    expect(await a.getTopic(s.endpoint, arn, s.signal)).toMatchObject({
      found: true,
      topic: {
        arn: d.TopicArn,
        fifo: d.FifoTopic === 'true',
        contentBasedDeduplication: d.ContentBasedDeduplication === 'true',
        confirmed: Number(d.SubscriptionsConfirmed),
        pending: Number(d.SubscriptionsPending),
      },
    });
    await g.sns.deleteTopic({ TopicArn: arn });
    await g.topicAbsent(arn);
    expect(await a.getTopic(s.endpoint, arn, s.signal)).toEqual({ found: false });
  }
});
test('studio.sns-request-delete', async ({ ctx, studio: s }) => {
  const g = direct(ctx),
    arn = await g.topic();
  expect((await g.counts(arn)).TopicArn).toBe(arn);
  await (await api(s)).deleteTopic(s.endpoint, arn, s.signal);
  await g.topicAbsent(arn);
});
test('studio.sns-request-unsubscribe', async ({ ctx, studio: s }) => {
  const g = direct(ctx),
    t = await g.topic(),
    arn = await g.sub(t, (await g.queue()).arn);
  expect(await g.rows(t)).toMatchObject([{ SubscriptionArn: arn }]);
  await (await api(s)).unsubscribe(s.endpoint, arn, s.signal);
  expect(await g.rows(t)).toEqual([]);
});

async function settings(ctx: Ctx, s: StudioCode) {
  const g = direct(ctx),
    a = await api(s),
    topic = await g.topic(),
    arn = await g.sub(topic, (await g.queue()).arn);
  const target = (await g.queue()).arn;
  const save = (value: string) => a.setSubscriptionSetting(s.endpoint, arn, { name: 'RedrivePolicy', value }, s.signal);
  const set = (AttributeValue?: string) =>
    g.sns.setSubscriptionAttributes({ SubscriptionArn: arn, AttributeName: 'RedrivePolicy', AttributeValue });
  return { g, a, topic, arn, target, save, set };
}
test('studio.sns-request-settings', async ({ ctx, studio: s }) => {
  const { g, a, arn, target, set } = await settings(ctx, s);
  const { deadLetterArnOf } = await s.load<{ deadLetterArnOf: (v?: string) => string | undefined }>(base + 'format.ts');
  const read = () => a.getSubscriptionSettings(s.endpoint, arn, s.signal);
  for (const expected of [target, undefined]) {
    await set(expected ? redrive(expected) : undefined);
    const actual = (await read()).RedrivePolicy;
    expect(actual).toBe((await g.attributes(arn)).RedrivePolicy);
    expect(deadLetterArnOf(actual)).toBe(expected);
  }
  await g.sns.unsubscribe({ SubscriptionArn: arn });
  await refused(g.attributes(arn), 'GetSubscriptionAttributes', read);
});
test('studio.sns-request-redrive-refusal', async ({ ctx, studio: s }) => {
  const { g, a, topic, arn, target, save, set } = await settings(ctx, s);
  await a.getSubscriptionSettings(s.endpoint, arn, s.signal);
  await g.sns.unsubscribe({ SubscriptionArn: arn });
  await refused(set(redrive(target)), 'SetSubscriptionAttributes', () => save(redrive(target)));
  expect(await g.rows(topic)).toEqual([]);
});
test('studio.sns-request-redrive', async ({ ctx, studio: s }) => {
  const { g, arn, target, save } = await settings(ctx, s);
  for (const deadLetterTargetArn of [target, (await g.queue()).arn]) {
    await save(redrive(deadLetterTargetArn));
    expect(JSON.parse((await g.attributes(arn)).RedrivePolicy!)).toEqual({ deadLetterTargetArn });
  }
});
test('studio.sns-request-redrive-remove', async ({ ctx, studio: s }) => {
  const { g, arn, target, set, save } = await settings(ctx, s);
  await set(redrive(target));
  expect((await g.attributes(arn)).RedrivePolicy).toContain(target);
  await query(
    ['SetSubscriptionAttributes'],
    () => save(''),
    (fields) => {
      expect(fields.has('AttributeValue')).toBe(false);
    },
  );
  expect((await g.attributes(arn)).RedrivePolicy).toBeUndefined();
});
test('studio.sns-request-saved-queue', async ({ ctx, studio: s }) => {
  const g = direct(ctx),
    a = await api(s),
    q = await g.queue();
  const sub = await g.sub(await g.topic(), q.arn, 'sqs', { RedrivePolicy: redrive(q.arn) });
  const saved = JSON.parse((await g.attributes(sub)).RedrivePolicy!).deadLetterTargetArn;
  const held = (arn: string) => a.isQueueHeld(s.endpoint, arn, s.signal);
  expect(saved).toBe((await g.queueRead(q.url)).QueueArn);
  expect(await held(saved)).toBe(true);
  for (const [i, value] of [
    [3, 'eu-west-1'],
    [4, '123456789012'],
  ] as const) {
    const parts = saved.split(':');
    parts[i] = value;
    expect(await held(parts.join(':'))).toBe(false);
  }
  await q.remove();
  await g.queueAbsent(q.url);
  expect(await held(saved)).toBe(false);
});

async function permissions(ctx: Ctx, s: StudioCode, protocol: string, write: boolean, url = false) {
  const g = direct(ctx),
    a = await api(s),
    topicArn = await g.topic(),
    other = await g.topic();
  const q = protocol === 'sqs' ? await g.queue() : undefined;
  const fn = q ? undefined : await g.functionTarget();
  const endpoint = q?.arn ?? fn!.arn;
  const target: Target = { topicArn, protocol, endpoint, ...(url ? { queueUrl: q!.url } : {}) };
  const read = () => a.readDelivery(s.endpoint, target, s.signal);
  const allow = () => a.allowDelivery(s.endpoint, target, s.signal);
  const add = (SourceArn: string) =>
    g.lambda.addPermission({
      FunctionName: endpoint,
      StatementId: g.name(),
      Principal: 'sns.amazonaws.com',
      Action: 'lambda:InvokeFunction',
      SourceArn,
    });
  const policy = async () =>
    JSON.parse(q ? (await g.queueRead(q.url)).Policy! : (await g.lambda.getPolicy({ FunctionName: endpoint })).Policy!);
  if (q) await q.policy(grant(endpoint, other));
  else await add(other);
  const before = await policy();
  expect(before.Statement).toHaveLength(1);
  expect(JSON.stringify(before.Statement)).toContain(other);
  if (write) expect(await allow()).toEqual({ outcome: 'added' });
  else {
    expect(await read()).toEqual({ kind: 'none' });
    if (q) await q.policy(grant(endpoint, topicArn));
    else await add(topicArn);
  }
  const after = await policy();
  if (write) {
    expect(after.Statement).toHaveLength(2);
    expect(after.Statement).toContainEqual(before.Statement[0]);
  }
  const added = after.Statement.find((st: object) => JSON.stringify(st).includes(topicArn));
  if (q) expect(added).toMatchObject(grant(endpoint, topicArn));
  else {
    expect(added).toMatchObject({
      Effect: 'Allow',
      Action: 'lambda:InvokeFunction',
      Resource: endpoint,
      Principal: { Service: 'sns.amazonaws.com' },
    });
    const conditions = Object.values(added.Condition as Record<string, Record<string, string>>);
    expect(
      conditions
        .flatMap((c) => Object.entries(c))
        .some(([key, value]) => key.toLowerCase() === 'aws:sourcearn' && value === topicArn),
    ).toBe(true);
  }
  if (!write) expect(await read()).toEqual({ kind: 'allowed' });
  if (url) {
    expect(await allow()).toEqual({ outcome: 'already-allowed' });
    expect(await policy()).toEqual(after);
  }
  if (q && (!write || url)) {
    await q.policy({ ...grant(endpoint, topicArn), Effect: 'Deny' });
    const ambiguous = await policy();
    expect(ambiguous.Statement[0].Effect).toBe('Deny');
    if (write) {
      expect(await allow()).toEqual({ outcome: 'not-changed', reason: expect.stringMatching(/\S/) });
      expect(await policy()).toEqual(ambiguous);
    } else expect(await read()).toEqual({ kind: 'unknown', reason: expect.stringMatching(/\S/) });
  }
  await (q ?? fn!).remove();
  const absent = () => (q ? g.queueAbsent(q.url) : g.functionAbsent(endpoint));
  await absent();
  if (!write) expect(await read()).toEqual({ kind: q ? 'queue-not-found' : 'function-not-found' });
  else if (q) expect(await allow()).toEqual({ outcome: 'not-changed', reason: expect.stringMatching(/\S/) });
  else
    await refused(
      g.lambda.addPermission({
        FunctionName: endpoint,
        StatementId: g.name(),
        Principal: 'sns.amazonaws.com',
        Action: 'lambda:InvokeFunction',
        SourceArn: topicArn,
      }),
      'AddPermission',
      allow,
    );
  await absent();
}
test('studio.sns-request-permission-sqs', async ({ ctx, studio }) => permissions(ctx, studio, 'sqs', false));
test('studio.sns-request-permission-lambda', async ({ ctx, studio }) => permissions(ctx, studio, 'lambda', false));
test('studio.sns-request-grant-sqs-url', async ({ ctx, studio }) => permissions(ctx, studio, 'sqs', true, true));
test('studio.sns-request-grant-sqs', async ({ ctx, studio }) => permissions(ctx, studio, 'sqs', true));
test('studio.sns-request-grant-lambda', async ({ ctx, studio }) => permissions(ctx, studio, 'lambda', true));

async function checkSubscription(g: Direct, t: string, arn: string, pending: boolean) {
  const attrs = await g.attributes(arn),
    rows = await g.rows(t),
    counts = await g.counts(t);
  expect(attrs).toMatchObject({ SubscriptionArn: arn, TopicArn: t, PendingConfirmation: String(pending) });
  expect(rows).toMatchObject([
    {
      Endpoint: attrs.Endpoint,
      Protocol: attrs.Protocol,
      SubscriptionArn: pending ? expect.not.stringMatching(arn) : arn,
    },
  ]);
  expect(Number(counts.SubscriptionsConfirmed)).toBe(pending ? 0 : 1);
  expect(Number(counts.SubscriptionsPending)).toBe(pending ? 1 : 0);
  return attrs;
}
async function subscribe(ctx: Ctx, s: StudioCode, protocol: string, withTarget: boolean) {
  const g = direct(ctx),
    a = await api(s);
  for (const [fifo, queueFifo] of protocol === 'sqs'
    ? [
        [false, false],
        [true, false],
        [true, true],
      ]
    : [[false, false]]) {
    const topicArn = await g.topic(fifo);
    let endpoint: string, subscriptionRoleArn: string | undefined;
    switch (protocol) {
      case 'sqs':
        endpoint = (await g.queue(queueFifo)).arn;
        break;
      case 'lambda':
        endpoint = (await g.functionTarget()).arn;
        break;
      case 'firehose':
        endpoint = (await (await g.streams())()).arn;
        subscriptionRoleArn = (await g.role('sns')).arn;
        break;
      case 'application':
        endpoint =
          topicArn.slice(0, topicArn.lastIndexOf(':') + 1) + 'endpoint/GCM/' + g.name() + '/' + crypto.randomUUID();
        break;
      case 'sms':
        endpoint = '+15555550100';
        break;
      case 'http':
      case 'https':
        endpoint = protocol + '://127.0.0.1:1/' + g.name();
        break;
      default:
        endpoint = g.name() + '@example.invalid';
    }
    const deadLetterTargetArn = withTarget ? (await g.queue(queueFifo)).arn : undefined;
    const arn = await a.subscribe(
      s.endpoint,
      {
        topicArn,
        protocol,
        endpoint,
        ...(subscriptionRoleArn ? { subscriptionRoleArn } : {}),
        ...(deadLetterTargetArn ? { deadLetterTargetArn } : {}),
      },
      s.signal,
    );
    expect(arn).toBeTruthy();
    const attrs = await checkSubscription(
      g,
      topicArn,
      arn,
      ['email', 'email-json', 'http', 'https'].includes(protocol),
    );
    expect(attrs).toMatchObject({ Endpoint: endpoint, Protocol: protocol });
    expect(attrs.SubscriptionRoleArn).toBe(subscriptionRoleArn);
    expect(attrs.RedrivePolicy ? JSON.parse(attrs.RedrivePolicy) : undefined).toEqual(
      withTarget ? { deadLetterTargetArn } : undefined,
    );
  }
}
async function invalid(ctx: Ctx, s: StudioCode, protocol: string) {
  const g = direct(ctx),
    a = await api(s),
    topicArn = await g.topic();
  const endpoint = protocol === 'sqs' ? (await g.queue()).arn : g.name();
  if (protocol === 'sqs') await g.sns.deleteTopic({ TopicArn: topicArn });
  await refused(
    g.sns.subscribe({ TopicArn: topicArn, Protocol: protocol, Endpoint: endpoint, ReturnSubscriptionArn: true }),
    'Subscribe',
    () => a.subscribe(s.endpoint, { topicArn, protocol, endpoint }, s.signal),
  );
  if (protocol === 'sqs') await g.topicAbsent(topicArn);
  else expect(await g.rows(topicArn)).toEqual([]);
}
async function confirm(ctx: Ctx, s: StudioCode, mode: string, auth = false) {
  const g = direct(ctx),
    a = await api(s),
    t = await g.topic();
  const { arn, token } =
    mode === 'bad'
      ? { arn: await g.sub(t, g.name() + '@example.invalid', 'email'), token: g.name() }
      : await g.pending(t);
  await checkSubscription(g, t, arn, true);
  const topicArn = ['gone', 'other'].includes(mode) ? await g.topic() : t;
  const send = () =>
    query(
      ['ConfirmSubscription'],
      () =>
        a.confirmSubscription(
          s.endpoint,
          { topicArn, token, ...(auth ? { authenticateOnUnsubscribe: true } : {}) },
          s.signal,
        ),
      (fields) => {
        expect(fields.getAll('AuthenticateOnUnsubscribe')).toEqual(auth ? ['true'] : []);
      },
    );
  if (mode === 'gone' || mode === 'bad') {
    if (mode === 'gone') await g.sns.deleteTopic({ TopicArn: topicArn });
    await refused(
      g.sns.confirmSubscription({
        TopicArn: topicArn,
        Token: token,
        AuthenticateOnUnsubscribe: auth ? 'true' : undefined,
      }),
      'ConfirmSubscription',
      send,
    );
    await checkSubscription(g, t, arn, true);
    return;
  }
  const untouched = mode === 'other' ? await g.sub(topicArn, g.name() + '@example.invalid', 'email') : undefined;
  expect(await send()).toBe(arn);
  if (untouched) {
    expect(await send()).toBe(arn);
    await checkSubscription(g, topicArn, untouched, true);
  }
  const confirmed = await checkSubscription(g, t, arn, false);
  expect(confirmed.ConfirmationWasAuthenticated).toBe(String(auth));
}
test('studio.sns-request-confirm-other', async ({ ctx, studio }) => confirm(ctx, studio, 'other', false));
test('studio.sns-request-subscribe-sqs', async ({ ctx, studio }) => subscribe(ctx, studio, 'sqs', false));
test('studio.sns-request-subscribe-sqs-redrive', async ({ ctx, studio }) => subscribe(ctx, studio, 'sqs', true));
test('studio.sns-request-subscribe-lambda', async ({ ctx, studio }) => subscribe(ctx, studio, 'lambda', false));
test('studio.sns-request-subscribe-lambda-redrive', async ({ ctx, studio }) => subscribe(ctx, studio, 'lambda', true));
test('studio.sns-request-subscribe-email', async ({ ctx, studio }) => subscribe(ctx, studio, 'email', false));
test('studio.sns-request-subscribe-email-redrive', async ({ ctx, studio }) => subscribe(ctx, studio, 'email', true));
test('studio.sns-request-subscribe-email-json', async ({ ctx, studio }) => subscribe(ctx, studio, 'email-json', false));
test('studio.sns-request-subscribe-email-json-redrive', async ({ ctx, studio }) =>
  subscribe(ctx, studio, 'email-json', true));
test('studio.sns-request-subscribe-http', async ({ ctx, studio }) => subscribe(ctx, studio, 'http', false));
test('studio.sns-request-subscribe-http-redrive', async ({ ctx, studio }) => subscribe(ctx, studio, 'http', true));
test('studio.sns-request-subscribe-https', async ({ ctx, studio }) => subscribe(ctx, studio, 'https', false));
test('studio.sns-request-subscribe-https-redrive', async ({ ctx, studio }) => subscribe(ctx, studio, 'https', true));
test('studio.sns-request-subscribe-sms', async ({ ctx, studio }) => subscribe(ctx, studio, 'sms', false));
test('studio.sns-request-subscribe-sms-redrive', async ({ ctx, studio }) => subscribe(ctx, studio, 'sms', true));
test('studio.sns-request-subscribe-application', async ({ ctx, studio }) =>
  subscribe(ctx, studio, 'application', false));
test('studio.sns-request-subscribe-application-redrive', async ({ ctx, studio }) =>
  subscribe(ctx, studio, 'application', true));
test('studio.sns-request-subscribe-firehose', async ({ ctx, studio }) => subscribe(ctx, studio, 'firehose', false));
test('studio.sns-request-subscribe-firehose-redrive', async ({ ctx, studio }) =>
  subscribe(ctx, studio, 'firehose', true));
test('studio.sns-request-refusal-email', async ({ ctx, studio }) => invalid(ctx, studio, 'email'));
test('studio.sns-request-refusal-email-json', async ({ ctx, studio }) => invalid(ctx, studio, 'email-json'));
test('studio.sns-request-refusal-http', async ({ ctx, studio }) => invalid(ctx, studio, 'http'));
test('studio.sns-request-refusal-https', async ({ ctx, studio }) => invalid(ctx, studio, 'https'));
test('studio.sns-request-refusal-sms', async ({ ctx, studio }) => invalid(ctx, studio, 'sms'));
test('studio.sns-request-subscribe-gone', async ({ ctx, studio }) => invalid(ctx, studio, 'sqs'));
test('studio.sns-request-confirm', async ({ ctx, studio }) => confirm(ctx, studio, 'valid', false));
test('studio.sns-request-confirm-refusal', async ({ ctx, studio }) => confirm(ctx, studio, 'bad', false));
test('studio.sns-request-confirm-authenticated', async ({ ctx, studio }) => confirm(ctx, studio, 'valid', true));
test('studio.sns-request-confirm-refusal-authenticated', async ({ ctx, studio }) => confirm(ctx, studio, 'bad', true));
test('studio.sns-request-confirm-gone', async ({ ctx, studio }) => confirm(ctx, studio, 'gone', false));

test('studio.sns-request-settings-dead-letter-queue-kind', async ({ ctx, studio: s }) => {
  const g = direct(ctx);
  const a = await api(s);
  const topicArn = await g.topic(true);
  const subscriptions = [];
  for (const fifo of [false, true]) {
    const endpoint = await g.queue(fifo);
    const arn = await g.sub(topicArn, endpoint.arn);
    subscriptions.push({ endpoint, arn });
  }
  const topic = await a.getTopic(s.endpoint, topicArn, s.signal);
  if (!topic.found) throw new Error('Studio did not find the seeded FIFO topic');
  expect(topic.topic.fifo).toBe(true);
  const page = await a.listSubscriptions(s.endpoint, topicArn, undefined, s.signal);
  expect(page.subscriptions).toHaveLength(subscriptions.length);
  const targets = [];
  for (const { endpoint, arn } of subscriptions) {
    const row = page.subscriptions.find((item) => item.arn === arn);
    if (!row) throw new Error('Missing subscription ' + arn);
    const held = await g.queueRead(endpoint.url);
    expect(row).toMatchObject({ protocol: 'sqs', endpoint: held.QueueArn, pending: false });
    const fifo = a.usesFifoDeadLetterQueue(row, topic.topic.fifo);
    expect(fifo).toBe(held.FifoQueue === 'true');
    const target = await g.queue(fifo);
    await a.setSubscriptionSetting(s.endpoint, arn, { name: 'RedrivePolicy', value: redrive(target.arn) }, s.signal);
    targets.push({ arn, deadLetterTargetArn: target.arn });
  }
  for (const { arn, deadLetterTargetArn } of targets) {
    const saved = await g.attributes(arn);
    expect(JSON.parse(saved.RedrivePolicy!)).toEqual({ deadLetterTargetArn });
  }
});
