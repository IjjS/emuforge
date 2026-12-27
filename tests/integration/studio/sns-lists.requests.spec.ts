import { expect, ownEmulatorStudio, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import { api, area, base, direct, refused, type Source } from './services/sns/requests';
import { waitFor } from './support/wait';

async function isolated(ctx: Ctx) {
  const { studio: s, emulatorPort } = await ownEmulatorStudio(ctx);
  return { s, g: direct(ctx, emulatorPort), a: await api(s) };
}
async function topics(ctx: Ctx, second: boolean) {
  const { s, g, a } = await isolated(ctx);
  async function page(token?: string) {
    const d = await g.sns.listTopics({ NextToken: token });
    expect(await a.listTopics(s.endpoint, token, s.signal)).toEqual({
      arns: (d.Topics ?? []).map((t) => t.TopicArn),
      nextToken: d.NextToken,
    });
    return d;
  }
  if (!second) expect((await page()).Topics ?? []).toEqual([]);
  for (let i = 0; i < 104; i++) await g.topic();
  const first = await g.sns.listTopics({});
  expect(first.NextToken).toBeTruthy();
  const result = await page(second ? first.NextToken : undefined);
  expect(result.Topics?.length).toBeGreaterThan(0);
  if (!second) {
    await g.sns.deleteTopic({ TopicArn: first.Topics![0]!.TopicArn });
    expect((await page()).Topics).not.toEqual(first.Topics);
  }
}
async function subscriptions(ctx: Ctx, s: StudioCode, second: boolean) {
  const g = direct(ctx),
    a = await api(s),
    t = await g.topic();
  const read = (token?: string) => a.listSubscriptions(s.endpoint, t, token, s.signal);
  const list = (NextToken?: string) => g.sns.listSubscriptionsByTopic({ TopicArn: t, NextToken });
  if (!second) {
    expect(await g.rows(t)).toEqual([]);
    expect(await read()).toEqual({ subscriptions: [] });
  }
  const pending = new Set<string>();
  for (let i = 0; i < 110; i++) {
    const address = i % 2 ? g.name() + '@example.invalid' : '+' + String(15555550000 + i);
    if (i % 2) pending.add(address);
    await g.sub(t, address, i % 2 ? 'email' : 'sms');
  }
  const first = await list();
  expect(first.NextToken).toBeTruthy();
  const token = second ? first.NextToken : undefined;
  const d = await list(token);
  const subscriptions = d.Subscriptions!.map((row) => ({
    arn: row.SubscriptionArn,
    endpoint: row.Endpoint,
    protocol: row.Protocol,
    pending: pending.has(row.Endpoint!),
  }));
  expect(subscriptions.length).toBeGreaterThan(0);
  expect(await read(token)).toEqual({ subscriptions, nextToken: d.NextToken });
  if (!second) {
    await g.sns.deleteTopic({ TopicArn: t });
    await refused(list(), 'ListSubscriptionsByTopic', () => read());
  }
}
async function roles(ctx: Ctx, second: boolean) {
  const { s, g } = await isolated(ctx);
  for (let i = 0; i < 55; i++) await g.role();
  const list = (Marker?: string) => g.iam.listRoles({ MaxItems: 50, Marker });
  const first = await list();
  expect(first.Marker).toBeTruthy();
  const token = second ? first.Marker : undefined,
    d = await list(token);
  type Role = { arn: string; name: string; description?: string };
  const { roleChoices } = await s.load<{ roleChoices: (endpoint: string, describe: unknown) => Source<Role> }>(
    area + 'components/role-choices.ts',
  );
  const { describeRole } = await s.load(base + 'endpoint-choices.ts');
  const page = await roleChoices(s.endpoint, describeRole).read(s.endpoint, '', token, s.signal);
  expect(page.items.length).toBeGreaterThan(0);
  expect(page.items.map(({ arn, name, description }) => ({ arn, name, description }))).toEqual(
    d.Roles!.map((r) => ({ arn: r.Arn, name: r.RoleName, description: r.Description || undefined })),
  );
  expect(page.next).toEqual(d.Marker);
}
async function queues(ctx: Ctx, kind: string, dead: boolean, prefix: boolean, exclude: boolean, second: boolean) {
  const { s, g } = await isolated(ctx);
  const stem = g.prefix + '-match',
    text = prefix ? stem : '';
  const without: string[] = [];
  const fifo = kind === 'fifo';
  if (prefix) await g.queue(fifo, g.prefix + '-different');
  if (kind !== 'any') for (let i = 0; i < 50; i++) await g.queue(!fifo, stem + '-a' + i);
  for (let i = 0; i < 56; i++) {
    const item = await g.queue(fifo || (kind === 'any' && i % 2 === 1), stem + '-b' + String(i).padStart(2, '0'));
    if (exclude && i === (second ? 52 : 0)) without.push(item.arn);
  }
  const { queueChoices } = await s.load<{ queueChoices: (endpoint: string, input: object) => Source<unknown> }>(
    area + 'components/queue-topic-choices.ts',
  );
  const source = queueChoices(s.endpoint, { kind, ...(dead ? { without } : {}) });
  async function directPage(next?: string) {
    const items = [];
    do {
      const result = await g.sqs.listQueues({ MaxResults: 50, NextToken: next, QueueNamePrefix: text || undefined });
      for (const url of result.QueueUrls ?? []) {
        const attrs = await g.queueRead(url),
          arn = attrs.QueueArn!,
          isFifo = attrs.FifoQueue === 'true';
        if ((kind === 'any' || fifo === isFifo) && !without.includes(arn))
          items.push({ arn, name: arn.split(':').at(-1), url, fifo: isFifo, byQueue: false });
      }
      next = result.NextToken;
    } while (!items.length && next);
    return { items, next };
  }
  const first = await directPage();
  expect(first.next).toBeTruthy();
  const token = second ? first.next : undefined;
  const expected = second ? await directPage(token) : first;
  expect(expected.items.length).toBeGreaterThan(0);
  expect(await source.read(s.endpoint, text, token, s.signal)).toEqual(expected);
}
async function streams(ctx: Ctx, second: boolean) {
  const { s, g, a } = await isolated(ctx),
    create = await g.streams();
  const list = (ExclusiveStartDeliveryStreamName?: string) =>
    g.fire.listDeliveryStreams({ ExclusiveStartDeliveryStreamName });
  for (let i = 0; i < 101; i++) await create();
  const first = await list();
  expect(first.HasMoreDeliveryStreams).toBe(true);
  const start = second ? first.DeliveryStreamNames!.at(-1) : undefined;
  const d = await list(start),
    names = d.DeliveryStreamNames!;
  expect(names.length).toBeGreaterThan(0);
  expect(await a.listDeliveryStreams(s.endpoint, start, s.signal)).toEqual({
    names,
    nextStart: d.HasMoreDeliveryStreams ? names.at(-1) : undefined,
  });
}
test('studio.sns-request-describe-stream', async ({ ctx }) => {
  const { s, g, a } = await isolated(ctx),
    create = await g.streams(),
    held = await create(),
    gone = await create();
  const names = (await g.fire.listDeliveryStreams({})).DeliveryStreamNames;
  expect(names).toEqual(expect.arrayContaining([held.name, gone.name]));
  const describe = (DeliveryStreamName: string) => g.fire.describeDeliveryStream({ DeliveryStreamName });
  for (const stream of [held, gone])
    expect(
      await waitFor(30000, async () => {
        const d = (await describe(stream.name)).DeliveryStreamDescription!;
        return d.DeliveryStreamStatus === 'ACTIVE' ? d : undefined;
      }),
    ).toBeDefined();
  const d = (await describe(held.name)).DeliveryStreamDescription!;
  expect(await a.describeDeliveryStream(s.endpoint, held.name, s.signal)).toEqual({
    name: d.DeliveryStreamName,
    arn: d.DeliveryStreamARN,
    type: d.DeliveryStreamType,
    status: d.DeliveryStreamStatus,
  });
  await gone.remove();
  await refused(describe(gone.name), 'DescribeDeliveryStream', () =>
    a.describeDeliveryStream(s.endpoint, gone.name, s.signal),
  );
});
test('studio.sns-request-applications', async ({ ctx }) => {
  const { s, g } = await isolated(ctx);
  const { platformApplicationChoices } = await s.load<{ platformApplicationChoices: (e: string) => Source<unknown> }>(
    base + 'endpoint-choices.ts',
  );
  const d = await g.sns.listPlatformApplications({});
  expect(d.PlatformApplications ?? []).toEqual([]);
  expect(await platformApplicationChoices(s.endpoint).read(s.endpoint, '', undefined, s.signal)).toEqual({
    items: [],
    next: d.NextToken,
  });
});
test('studio.sns-request-endpoints', async ({ ctx, studio: s }) => {
  const g = direct(ctx),
    topic = await g.topic();
  const arn = topic.slice(0, topic.lastIndexOf(':') + 1) + 'app/GCM/' + g.name();
  const { platformEndpointChoices } = await s.load<{
    platformEndpointChoices: (e: string, arn: string) => Source<unknown>;
  }>(base + 'endpoint-choices.ts');
  await refused(
    g.sns.listEndpointsByPlatformApplication({ PlatformApplicationArn: arn }),
    'ListEndpointsByPlatformApplication',
    () => platformEndpointChoices(s.endpoint, arn).read(s.endpoint, '', undefined, s.signal),
  );
});
test('studio.sns-request-topics', async ({ ctx }) => topics(ctx, false));
test('studio.sns-request-subscriptions', async ({ ctx, studio }) => subscriptions(ctx, studio, false));
test('studio.sns-request-roles', async ({ ctx }) => roles(ctx, false));
test('studio.sns-request-streams', async ({ ctx }) => streams(ctx, false));
test('studio.sns-request-queues-endpoint-standard', async ({ ctx }) =>
  queues(ctx, 'standard', false, false, false, false));
test('studio.sns-request-queues-endpoint-standard-prefix', async ({ ctx }) =>
  queues(ctx, 'standard', false, true, false, false));
test('studio.sns-request-queues-endpoint-any', async ({ ctx }) => queues(ctx, 'any', false, false, false, false));
test('studio.sns-request-queues-endpoint-any-prefix', async ({ ctx }) => queues(ctx, 'any', false, true, false, false));
test('studio.sns-request-queues-dead-standard', async ({ ctx }) => queues(ctx, 'standard', true, false, false, false));
test('studio.sns-request-queues-dead-standard-exclude', async ({ ctx }) =>
  queues(ctx, 'standard', true, false, true, false));
test('studio.sns-request-queues-dead-standard-prefix', async ({ ctx }) =>
  queues(ctx, 'standard', true, true, false, false));
test('studio.sns-request-queues-dead-standard-prefix-exclude', async ({ ctx }) =>
  queues(ctx, 'standard', true, true, true, false));
test('studio.sns-request-queues-dead-fifo', async ({ ctx }) => queues(ctx, 'fifo', true, false, false, false));
test('studio.sns-request-queues-dead-fifo-exclude', async ({ ctx }) => queues(ctx, 'fifo', true, false, true, false));
test('studio.sns-request-queues-dead-fifo-prefix', async ({ ctx }) => queues(ctx, 'fifo', true, true, false, false));
test('studio.sns-request-queues-dead-fifo-prefix-exclude', async ({ ctx }) =>
  queues(ctx, 'fifo', true, true, true, false));
test('studio.sns-request-topics-next', async ({ ctx }) => topics(ctx, true));
test('studio.sns-request-subscriptions-next', async ({ ctx, studio }) => subscriptions(ctx, studio, true));
test('studio.sns-request-roles-next', async ({ ctx }) => roles(ctx, true));
test('studio.sns-request-streams-next', async ({ ctx }) => streams(ctx, true));
test('studio.sns-request-queues-endpoint-standard-next', async ({ ctx }) =>
  queues(ctx, 'standard', false, false, false, true));
test('studio.sns-request-queues-endpoint-standard-prefix-next', async ({ ctx }) =>
  queues(ctx, 'standard', false, true, false, true));
test('studio.sns-request-queues-endpoint-any-next', async ({ ctx }) => queues(ctx, 'any', false, false, false, true));
test('studio.sns-request-queues-endpoint-any-prefix-next', async ({ ctx }) =>
  queues(ctx, 'any', false, true, false, true));
test('studio.sns-request-queues-dead-standard-next', async ({ ctx }) =>
  queues(ctx, 'standard', true, false, false, true));
test('studio.sns-request-queues-dead-standard-exclude-next', async ({ ctx }) =>
  queues(ctx, 'standard', true, false, true, true));
test('studio.sns-request-queues-dead-standard-prefix-next', async ({ ctx }) =>
  queues(ctx, 'standard', true, true, false, true));
test('studio.sns-request-queues-dead-standard-prefix-exclude-next', async ({ ctx }) =>
  queues(ctx, 'standard', true, true, true, true));
test('studio.sns-request-queues-dead-fifo-next', async ({ ctx }) => queues(ctx, 'fifo', true, false, false, true));
test('studio.sns-request-queues-dead-fifo-exclude-next', async ({ ctx }) =>
  queues(ctx, 'fifo', true, false, true, true));
test('studio.sns-request-queues-dead-fifo-prefix-next', async ({ ctx }) =>
  queues(ctx, 'fifo', true, true, false, true));
test('studio.sns-request-queues-dead-fifo-prefix-exclude-next', async ({ ctx }) =>
  queues(ctx, 'fifo', true, true, true, true));
