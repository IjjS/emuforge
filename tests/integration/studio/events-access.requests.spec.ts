import { EnvError } from './support/check';
import { expect, test, type StudioCode } from './support/request-check';
import {
  AccessSeed,
  classify,
  document,
  functions,
  source,
  statement,
  type Fn,
  type Saved,
} from './services/events/access';
import {
  eventsOk,
  rulesNamedDirect,
  ruleApi,
  targetApi,
  targetForm,
  type TargetResource,
  type Page,
} from './services/events/events-requests';

type Call = (endpoint: string, target: Saved, signal: AbortSignal) => Promise<{ kind: string }>;
const access = (studio: StudioCode) =>
  studio.load<{ readTargetAccess: Call; allowTargetAccess: Call }>(source + '/target-access-api.ts');

async function inspect(studio: StudioCode, target: Saved, read: () => Promise<unknown>, kind: string) {
  const before = await read();
  const result = await (await access(studio)).readTargetAccess(studio.endpoint, target, studio.signal);
  expect(result.kind).toBe(kind);
  expect(await read()).toEqual(before);
}
async function submit(studio: StudioCode, a: AccessSeed, target: Saved, kind = 'confirmed') {
  const before = await a.targets();
  const result = await (await access(studio)).allowTargetAccess(studio.endpoint, target, studio.signal);
  expect(result).toEqual({ kind });
  expect(await a.targets()).toEqual(before);
}

// A fixture bound only. The direct listing decides when there is a second page.
const maxFixtureFunctions = 120;

test('studio.events-request-function-choices', async ({ ctx, studio }) => {
  const a = new AccessSeed(ctx, 'choices');
  const made: Fn[] = [];
  for (;;) {
    if (made.length >= maxFixtureFunctions) {
      throw new EnvError(`Direct ListFunctions returned no marker after ${made.length} functions`);
    }
    made.push(await a.createFunction('fn-' + made.length));
    if ((await a.lambda('GET', functions + '/')).NextMarker) break;
  }
  for (const fn of made) await a.active(fn);
  const { targetChoiceSource } = await studio.load<{
    targetChoiceSource(
      kind: 'lambda',
      endpoint: string,
    ): {
      read(
        endpoint: string,
        text: string,
        token: string | undefined,
        signal: AbortSignal,
      ): Promise<Page<TargetResource>>;
      optionOf(item: TargetResource): TargetResource;
    };
  }>(source + '/target-sources.ts');
  const choices = targetChoiceSource('lambda', studio.endpoint);
  const seen: string[] = [];
  let token: string | undefined;
  let pages = 0;
  do {
    const direct = await a.lambda('GET', functions + '/', null, token ? { Marker: token } : {});
    const page = await choices.read(studio.endpoint, '', token, studio.signal);
    expect(page.next).toBe(direct.NextMarker);
    expect(page.items.map((item) => choices.optionOf(item))).toEqual(
      direct.Functions.map(({ FunctionName, FunctionArn, Runtime }: Fn) => ({
        value: FunctionArn,
        label: FunctionName,
        description: Runtime ? Runtime + ' · ' + FunctionArn : FunctionArn,
      })),
    );
    seen.push(...page.items.map((item) => item.value));
    token = page.next;
    pages++;
  } while (token);
  expect(pages).toBeGreaterThan(1);
  expect(seen).toEqual(expect.arrayContaining(made.map((fn) => fn.FunctionArn)));
  await a.finish();
});

test('studio.events-request-add-function-target', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'add').rule();
  const fn = await a.fn();
  const before = await a.functionPolicy(fn);
  const targets = [{ Id: 'whole', Arn: fn.FunctionArn }];
  await (await targetApi(studio)).putRuleTargets(studio.endpoint, a.bus, a.ruleName, targets, studio.signal);
  expect(await a.targets()).toEqual(targets);
  expect(await a.functionPolicy(fn)).toEqual(before);
  await a.finish();
});

const RetryPolicy = { MaximumRetryAttempts: 3, MaximumEventAgeInSeconds: 600 };

test('studio.events-request-create-mixed-function-targets', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'mixed').rule();
  const fn = await a.fn();
  const q = await a.seed.queue(a.prefix);
  const before = await a.functionPolicy(fn);
  const queueBefore = await a.queuePolicy(q);
  const targets = [
    { Id: 'function', Arn: fn.FunctionArn, InputPath: '$.detail', RetryPolicy },
    { Id: 'queue', Arn: q.arn, Input: '{"route":"audit"}' },
  ];
  await (await targetApi(studio)).putRuleTargets(studio.endpoint, a.bus, a.ruleName, targets, studio.signal);
  expect(await a.targets()).toEqual(targets);
  expect(await a.functionPolicy(fn)).toEqual(before);
  expect(await a.queuePolicy(q)).toEqual(queueBefore);
  await a.finish();
});

test('studio.events-request-edit-function-target', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'edit').rule();
  const fn = await a.fn();
  const before = await a.functionPolicy(fn);
  await a.target(fn.FunctionArn, { InputPath: '$.source', RetryPolicy });
  const original = (await a.targets())[0]!;
  const draft = (await targetForm(studio)).targetDraftFrom(original);
  const path = '$.detail';
  expect(
    await (await targetApi(studio)).saveTarget(studio.endpoint, a.bus, a.ruleName, { ...draft, path }, studio.signal),
  ).toEqual({ kind: 'saved' });
  expect(await a.targets()).toEqual([{ ...original, InputPath: path }]);
  expect(await a.functionPolicy(fn)).toEqual(before);
  await a.finish();
});

const send = 'sqs:SendMessage';
const publish = 'sns:Publish';
const invoke = 'lambda:InvokeFunction';
const logs = ['logs:CreateLogStream', 'logs:PutLogEvents'];

test('studio.events-request-inspect-queue-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'iq', ctx.emulatorPort, true).rule();
  const q = await a.seed.queue(a.prefix);
  const t = await a.target(q.arn);
  const read = () => a.queuePolicy(q);
  expect(await read()).toBeUndefined();
  await inspect(studio, t, read, 'missing');
  const wrong = statement('Wrong', q.arn, send, await a.other());
  const right = statement('Right', q.arn, send, a.ruleArn);
  await a.setQueue(q, document(wrong));
  await inspect(studio, t, read, 'missing');
  await a.setQueue(q, document(wrong, right));
  await inspect(studio, t, read, 'allowed');
  await a.setQueue(q, document(wrong, right, { ...right, Sid: 'Stop', Effect: 'Deny' }));
  await inspect(studio, t, read, 'denied');
  await a.finish();
});

test('studio.events-request-allow-queue-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'aq', ctx.emulatorPort, true).rule();
  const q = await a.seed.queue(a.prefix);
  const t = await a.target(q.arn);
  expect(await a.queuePolicy(q)).toBeUndefined();
  await submit(studio, a, t);
  const granted = await a.queuePolicy(q);
  await a.verifyGrant(t, undefined, granted, send);
  await submit(studio, a, t, 'allowed');
  expect(await a.queuePolicy(q)).toEqual(granted);
  await a.finish();
});

test('studio.events-request-append-queue-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'fifo').rule();
  const q = await a.seed.queue(a.prefix + '.fifo');
  await a.sqs('SetQueueAttributes', { QueueUrl: q.url, Attributes: { ContentBasedDeduplication: 'true' } });
  await a.setQueue(q, document(statement('Existing', q.arn, 'sqs:GetQueueAttributes')));
  const t = await a.target(q.arn, { SqsParameters: { MessageGroupId: 'orders' } });
  const before = await a.queuePolicy(q);
  const dedup = (await a.attributes(q)).ContentBasedDeduplication;
  expect(dedup).toBe('true');
  await submit(studio, a, t);
  await a.verifyGrant(t, before, await a.queuePolicy(q), send);
  expect((await a.attributes(q)).ContentBasedDeduplication).toBe(dedup);
  await a.finish();
});

test('studio.events-request-inspect-topic-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'it').rule();
  const arn = await a.seed.topic(a.prefix);
  const t = await a.target(arn);
  const read = () => a.topicPolicy(arn);
  const owner = await read();
  expect(owner.Statement.length).toBeGreaterThan(0);
  await inspect(studio, t, read, 'missing');
  const grant = statement('External', arn, publish);
  await a.setTopic(arn, { ...owner, Statement: [...owner.Statement, grant] });
  await inspect(studio, t, read, 'allowed');
  await a.setTopic(arn, {
    ...owner,
    Statement: [...owner.Statement, grant, { ...grant, Sid: 'Stop', Effect: 'Deny' }],
  });
  await inspect(studio, t, read, 'denied');
  await a.finish();
});

test('studio.events-request-allow-topic-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'at').rule();
  const arn = await a.seed.topic(a.prefix);
  const t = await a.target(arn);
  const read = () => a.topicPolicy(arn);
  const owner = await read();
  await inspect(studio, t, read, 'missing');
  const changed = { ...owner, Statement: [...owner.Statement, statement('External', arn, publish, await a.other())] };
  await a.setTopic(arn, changed);
  expect(await read()).toEqual(changed);
  await submit(studio, a, t);
  await a.verifyGrant(t, changed, await read(), publish);
  await a.finish();
});

test('studio.events-request-inspect-log-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'il').rule();
  const arn = await a.group();
  const t = await a.target(arn);
  const read = () => Promise.all([a.policies(), a.policies(arn)]);
  const create = statement('Create', arn + ':*', 'logs:CreateLogStream', a.ruleArn);
  await a.putLogs('create', document(create));
  await inspect(studio, t, read, 'missing');
  await a.putLogs('write', document(statement('Write', arn + ':log-stream:*', 'logs:PutLogEvents', a.ruleArn)), arn);
  await inspect(studio, t, read, 'allowed');
  await a.putLogs('deny', document({ ...create, Sid: 'Stop', Effect: 'Deny' }));
  await inspect(studio, t, read, 'denied');
  await a.finish();
});

async function grantLogs(studio: StudioCode, a: AccessSeed, arn: string, t: Saved, update: boolean) {
  const account = await a.policies();
  const before = await a.policies(arn);
  expect(before).toHaveLength(update ? 1 : 0);
  await submit(studio, a, t);
  expect(await a.policies()).toEqual(account);
  const after = await a.policies(arn);
  expect(after).toHaveLength(1);
  const current = after[0]!;
  expect(current.resourceArn).toBe(arn);
  expect(current.revisionId).toBeTruthy();
  if (before[0]) {
    expect(current.policyName).toBe(before[0].policyName);
    expect(current.revisionId).not.toBe(before[0].revisionId);
  }
  await a.verifyGrant(
    t,
    before[0] ? JSON.parse(before[0].policyDocument) : undefined,
    JSON.parse(current.policyDocument),
    logs,
  );
}

test('studio.events-request-allow-log-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'al').rule();
  const arn = await a.group();
  const unrelated = await a.seed.logGroup(a.prefix + '-other');
  for (const action of logs)
    await a.putLogs(action.split(':')[1]!, document(statement('Existing', unrelated + ':*', action)));
  await grantLogs(studio, a, arn, await a.target(arn), false);
  await a.finish();
});

test('studio.events-request-update-log-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'ul').rule();
  const arn = await a.group();
  await a.putLogs('group', document(statement('Plain', arn, logs, a.ruleArn)), arn);
  await grantLogs(studio, a, arn, await a.target(arn + ':*'), true);
  await a.finish();
});

test('studio.events-request-inspect-function-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'if').rule();
  const fn = await a.fn();
  const t = await a.target(fn.FunctionArn);
  const read = () => a.functionPolicy(fn);
  expect(await read()).toBeUndefined();
  await inspect(studio, t, read, 'missing');
  await a.permission(fn, 'Wrong', await a.other());
  await inspect(studio, t, read, 'missing');
  await a.permission(fn, 'Right', a.ruleArn);
  await inspect(studio, t, read, 'allowed');
  await a.finish();
});

test('studio.events-request-allow-function-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'af').rule();
  const fn = await a.fn();
  const t = await a.target(fn.FunctionArn);
  const other = await a.other();
  await a.permission(fn, 'Unrelated', a.ruleArn, 'sns.amazonaws.com');
  await a.permission(fn, 'Wrong', other);
  const before = await a.functionPolicy(fn);
  expect(before?.Statement).toHaveLength(2);
  await submit(studio, a, t);
  await a.verifyGrant(t, before, await a.functionPolicy(fn), invoke, other);
  await a.finish();
});

test('studio.events-request-missing-access-destinations', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'gone').rule();
  const destinations = new AccessSeed(ctx, 'deleted');
  const group = await destinations.seed.logGroup(destinations.prefix);
  await a.seed.logGroup(destinations.prefix + '-' + a.prefix);
  const saved = await a.save(
    { Id: 'queue', Arn: (await destinations.seed.queue(destinations.prefix)).arn },
    { Id: 'topic', Arn: await destinations.seed.topic(destinations.prefix) },
    { Id: 'log', Arn: group },
    { Id: 'function', Arn: (await destinations.fn()).FunctionArn },
  );
  expect(saved).toHaveLength(4);
  const before = await a.targets();
  await destinations.finish();
  for (const t of saved) await inspect(studio, t, () => a.targets(), 'destination-missing');
  expect(await a.targets()).toEqual(before);
  await a.finish();
});

test('studio.events-request-changed-access-target', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'changed').rule();
  const first = await a.seed.queue(a.prefix + '-a');
  const second = await a.seed.queue(a.prefix + '-b');
  const read = () => Promise.all([a.queuePolicy(first), a.queuePolicy(second)]);
  const before = await read();
  const t = await a.target(first.arn);
  await inspect(studio, t, read, 'missing');
  await a.target(second.arn);
  expect(await a.targets()).toEqual([{ Id: t.targetId, Arn: second.arn }]);
  await submit(studio, a, t, 'changed');
  expect(await read()).toEqual(before);
  await eventsOk(ctx, a.port, 'RemoveTargets', { EventBusName: a.bus, Rule: a.ruleName, Ids: [t.targetId] });
  expect(await a.targets()).toEqual([]);
  await submit(studio, a, t, 'changed');
  expect(await read()).toEqual(before);
  await eventsOk(ctx, a.port, 'DeleteRule', { EventBusName: a.bus, Name: a.ruleName });
  const rules = () => rulesNamedDirect(ctx, a.port, a.bus, a.ruleName);
  expect(await rules()).toEqual([]);
  expect(await (await access(studio)).allowTargetAccess(studio.endpoint, t, studio.signal)).toEqual({
    kind: 'changed',
  });
  expect(await rules()).toEqual([]);
  expect(await read()).toEqual(before);
  await a.finish();
});

test('studio.events-request-skip-external-grant', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'external').rule();
  const arn = await a.seed.topic(a.prefix);
  const t = await a.target(arn);
  const read = () => a.topicPolicy(arn);
  await inspect(studio, t, read, 'missing');
  const owner = await read();
  await a.setTopic(arn, { ...owner, Statement: [...owner.Statement, statement('External', arn, publish, a.ruleArn)] });
  const external = await read();
  await submit(studio, a, t, 'allowed');
  expect(await read()).toEqual(external);
  await a.finish();
});

test('studio.events-request-block-uncertain-access', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'unclear').rule();
  const q = await a.seed.queue(a.prefix);
  const t = await a.target(q.arn);
  const read = () => a.queuePolicy(q);
  const grant = statement('External', q.arn, send, a.ruleArn);
  await a.setQueue(q, document({ ...grant, Principal: '*' }));
  await inspect(studio, t, read, 'unknown');
  await a.setQueue(q, document({ ...grant, Condition: { Bool: { 'aws:SecureTransport': 'true' } } }));
  await inspect(studio, t, read, 'unknown');
  await a.setQueue(q, document({ ...grant, Effect: 'Deny' }));
  await inspect(studio, t, read, 'denied');
  await a.finish();
});

test('studio.events-request-classify-saved-targets', async ({ ctx, studio }) => {
  const a = await new AccessSeed(ctx, 'kinds').rule();
  const fn = await a.fn();
  const targets = ['', ':live', ':1', ':$LATEST'].map((suffix, i) => ({ Id: 'fn-' + i, Arn: fn.FunctionArn + suffix }));
  await a.save(...targets);
  const listed = await (await ruleApi(studio)).listRuleTargets(studio.endpoint, a.bus, a.ruleName, studio.signal);
  const { classifyTargetAccess } = await classify(ctx);
  expect(await a.targets()).toEqual(targets);
  expect([...listed].sort((x, y) => x.Id.localeCompare(y.Id))).toEqual(targets);
  for (const { Arn } of listed) {
    const identity = classifyTargetAccess(a.ruleArn, Arn);
    if (Arn === fn.FunctionArn) expect(identity?.kind).toBe('lambda');
    else expect(identity).toBeUndefined();
  }
  await a.finish();
});
