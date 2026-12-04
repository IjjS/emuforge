// Request checks of EventBridge's rules, targets and sent events (issue 741, test-criteria/events.md, "Request
// scenarios of EventBridge", the file of `rule-api.ts`, `rule-create-api.ts`, `rule-change-api.ts`, `target-api.ts`,
// `target-sources.ts` and `send-api.ts`; readings EB1, EB2, EB3, EB9, EB10). Each check names what it makes with its
// own prefix and removes it when it ends (`EventsSeeded`). A state, a message, an ARN or a code a line compares is
// read from the emulator in the run; Studio's page size is read from the request Studio's code sent. That a rule's
// queue receives a sent event is the emulator's delivery and no scenario.

import { EnvError } from './support/check';
import { expect, test, type StudioCode } from './support/request-check';
import { sentBodies, sentNumber } from './support/sent-bodies';
import { checkPrefix } from './support/service-screens';
import {
  eventsOk,
  EventsSeeded,
  everyPage,
  format,
  refusalDirect,
  ruleApi,
  ruleChangeApi,
  ruleCreateApi,
  ruleDirect,
  ruleForm,
  rulesDirect,
  rulesNamedDirect,
  sendApi,
  sendForm,
  targetApi,
  targetForm,
  targetsDirect,
  targetSources,
  topicReported,
  type DirectRule,
  type DirectTarget,
  type Page,
  type StudioRule,
  type TargetDraft,
  type TargetResource,
} from './services/events/events-requests';

/** The most rules a check makes before it gives up on a second page. */
const MOST_RULES = 200;

const PATTERN = JSON.stringify({ source: ['check.orders'] });

const shown = (rule: StudioRule | DirectRule) => ({
  name: rule.Name,
  state: rule.State,
  description: rule.Description,
  pattern: rule.EventPattern,
  schedule: rule.ScheduleExpression,
  bus: rule.EventBusName,
});
const byName = <T extends { name?: string }>(rows: T[]) =>
  [...rows].sort((a, b) => ((a.name ?? '') < (b.name ?? '') ? -1 : 1));
const byId = (targets: DirectTarget[]) => [...targets].sort((a, b) => (a.Id < b.Id ? -1 : 1));

/** The targets of a rule in the emulator's own order, directly. */
async function targetsInOrder(ctx: Parameters<typeof eventsOk>[0], port: number, bus: string, rule: string) {
  const targets: DirectTarget[] = [];
  let token: string | undefined;
  do {
    const answer = await eventsOk(ctx, port, 'ListTargetsByRule', {
      Rule: rule,
      EventBusName: bus,
      ...(token === undefined ? {} : { NextToken: token }),
    });
    targets.push(...((answer.json.Targets ?? []) as DirectTarget[]));
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return targets;
}

/** The option of Studio's list of a kind for which `holds` is true, over the list's pages. */
async function optionOf(
  what: string,
  studio: StudioCode,
  list: (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<Page<TargetResource>>,
  holds: (option: TargetResource) => boolean,
): Promise<TargetResource> {
  const found = (await everyPage((token) => list(studio.endpoint, token, studio.signal))).flat().filter(holds);
  expect(found.length, `${what}: one option`).toBe(1);
  return found[0]!;
}

test('studio.events-request-list-rules', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-rules');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await ruleApi(studio);
  const { ruleStateText } = await format(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const described = await seeded.rule(bus, `${prefix}-alpha`, { pattern: PATTERN, description: `${prefix} described` });
  const disabled = await seeded.rule(bus, `${prefix}-beta`, { pattern: PATTERN, disabled: true });
  const scheduled = await seeded.rule('default', `${prefix}-hourly`, { schedule: 'rate(1 hour)' });
  const both = await seeded.rule('default', `${prefix}-mixed`, { pattern: PATTERN, schedule: 'rate(2 hours)' });

  const ofBus = await api.listRules(studio.endpoint, bus, '', undefined, studio.signal);
  const direct = await rulesDirect(ctx, seeded.port, bus);
  expect(direct.map((rule) => rule.Name).sort(), 'the emulator reports the two rules of the bus').toEqual(
    [described, disabled].sort(),
  );
  expect(byName(ofBus.items.map(shown)), 'the bus and no prefix: its two rules as the emulator reports them').toEqual(
    byName(direct.map(shown)),
  );
  const read = (name: string) => ofBus.items.find((rule) => rule.Name === name);
  expect(read(described)?.Description, 'the description given').toBe(`${prefix} described`);
  expect(read(described)?.EventPattern, 'the emulator gave a pattern').toBeTruthy();
  expect(read(described)?.EventBusName, 'the bus given').toBe(bus);

  const one = await api.listRules(studio.endpoint, bus, `${prefix}-al`, undefined, studio.signal);
  expect(one.items.map((rule) => rule.Name), "a prefix one rule's name starts with: that rule alone").toEqual([described]);

  const standing = await api.listRules(studio.endpoint, 'default', prefix, undefined, studio.signal);
  const standingDirect = await rulesDirect(ctx, seeded.port, 'default', prefix);
  expect(standingDirect.map((rule) => rule.Name).sort(), 'the emulator reports the two rules of default').toEqual(
    [scheduled, both].sort(),
  );
  expect(byName(standing.items.map(shown)), 'default and the prefix: the two rules as the emulator reports them').toEqual(
    byName(standingDirect.map(shown)),
  );
  const standingRead = (name: string) => standing.items.find((rule) => rule.Name === name);
  expect(standingRead(scheduled)?.ScheduleExpression, 'the emulator gave a schedule expression').toBeTruthy();
  expect(standingRead(both)?.ScheduleExpression, 'and one for the second').toBeTruthy();
  expect(standingRead(both)?.EventPattern, 'the second with its pattern too').toBeTruthy();

  // EB3: a word for each state, never the raw state; one for the enabled rules, another for the disabled one.
  const enabledState = read(described)?.State;
  const disabledState = read(disabled)?.State;
  expect(enabledState, 'the emulator gave a state').toBeTruthy();
  expect(disabledState, 'and another for the disabled rule').not.toBe(enabledState);
  const enabledWord = ruleStateText(enabledState);
  const disabledWord = ruleStateText(disabledState);
  expect(enabledWord, 'a word that is not the raw state').not.toBe(enabledState);
  expect(disabledWord, 'a word that is not the raw state').not.toBe(disabledState);
  expect(disabledWord, 'another word for the disabled rule').not.toBe(enabledWord);
  for (const rule of standing.items)
    expect(ruleStateText(rule.State), `${String(rule.Name)}: the word of the enabled rules`).toBe(enabledWord);

  await seeded.removeAll();
});

test('studio.events-request-list-rules-pages', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-rule-pages');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await ruleApi(studio);
  const sent = sentBodies(ctx);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const made: string[] = [];
  const make = async () => {
    made.push(await seeded.rule(bus, `${prefix}-${String(made.length).padStart(3, '0')}`, { pattern: PATTERN }));
  };
  await make();

  await api.listRules(studio.endpoint, bus, '', undefined, studio.signal);
  const size = sentNumber(sent, 'ListRules', 'Limit');
  ctx.log(`Studio's page size of ListRules: ${String(size)}`);
  const truncated = async () =>
    (await eventsOk(ctx, seeded.port, 'ListRules', { EventBusName: bus, Limit: size })).json.NextToken !== undefined;
  while (!(await truncated())) {
    if (made.length >= MOST_RULES)
      throw new EnvError(`a direct ListRules of ${String(size)} gives no token after ${String(MOST_RULES)} rules`);
    await make();
  }
  // Should the emulator give a token for a list that ends with the page, one more rule is on the second page.
  await make();

  const pages = await everyPage((token) => api.listRules(studio.endpoint, bus, '', token, studio.signal));
  expect(pages[0]?.length, "no token: as many rules as Studio's page size").toBe(size);
  expect(pages.length, 'and a token').toBeGreaterThan(1);
  expect(
    pages
      .flat()
      .map((rule) => rule.Name ?? '')
      .sort(),
    'the pages hold every rule the check made, each once',
  ).toEqual([...made].sort());

  await seeded.removeAll();
});

test('studio.events-request-read-a-rule', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-read-rule');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await ruleApi(studio);
  const create = await ruleCreateApi(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const name = await seeded.rule(bus, `${prefix}-rule`, { pattern: PATTERN, description: `${prefix} described` });
  await seeded.rule(bus, '.', { pattern: PATTERN, description: `${prefix} one dot` });
  await seeded.rule(bus, '..', { pattern: PATTERN, description: `${prefix} two dots` });
  const missing = `${prefix}-none`;
  const missingBus = `${prefix}-no-bus`;

  const read = await api.getRule(studio.endpoint, bus, name, studio.signal);
  const direct = await ruleDirect(ctx, seeded.port, bus, name);
  expect(read.kind, "the bus and the rule's name: found").toBe('found');
  if (read.kind !== 'found') throw new Error('unreachable');
  expect({ ...shown(read.rule), arn: read.rule.Arn }, 'as the emulator reports it').toEqual({
    ...shown(direct),
    arn: direct.Arn,
  });
  expect(read.rule.Arn, 'the emulator gave an ARN').toBeTruthy();
  expect(read.rule.Description, 'the description given').toBe(`${prefix} described`);
  expect(read.rule.EventBusName, 'the bus given').toBe(bus);

  for (const [dots, description] of [
    ['.', `${prefix} one dot`],
    ['..', `${prefix} two dots`],
  ] as const) {
    const dotted = await api.getRule(studio.endpoint, bus, dots, studio.signal);
    expect(dotted.kind, `the rule named ${dots}: found`).toBe('found');
    if (dotted.kind !== 'found') throw new Error('unreachable');
    expect(dotted.rule.Description, 'with its own description').toBe(description);
  }

  const noRule = await refusalDirect(ctx, seeded.port, 'DescribeRule', { Name: missing, EventBusName: bus });
  expect(await api.getRule(studio.endpoint, bus, missing, studio.signal), 'a name the bus holds no rule of: not found (EB1)').toEqual(
    { kind: 'not-found', message: noRule.message },
  );
  const noBus = await refusalDirect(ctx, seeded.port, 'DescribeRule', { Name: name, EventBusName: missingBus });
  expect(await api.getRule(studio.endpoint, missingBus, name, studio.signal), 'a bus name not held: not found').toEqual({
    kind: 'not-found',
    message: noBus.message,
  });

  expect(await create.ruleNameTaken(studio.endpoint, bus, name, studio.signal), "the rule's name is taken").toBe(true);
  expect(await create.ruleNameTaken(studio.endpoint, bus, missing, studio.signal), 'a name the bus holds no rule of is not').toBe(
    false,
  );

  await seeded.removeAll();
});

test('studio.events-request-create-a-rule', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-make-rule');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const create = await ruleCreateApi(studio);
  const form = await ruleForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  // The states of a rule made directly enabled and of one made directly disabled, as the emulator reports them.
  const enabled = (await ruleDirect(ctx, seeded.port, bus, await seeded.rule(bus, `${prefix}-on`, { pattern: PATTERN }))).State;
  const disabled = (
    await ruleDirect(ctx, seeded.port, bus, await seeded.rule(bus, `${prefix}-off`, { pattern: PATTERN, disabled: true }))
  ).State;
  expect(disabled, 'the emulator tells the two states apart').not.toBe(enabled);

  const matched = `${prefix}-pattern`;
  await create.createRule(
    studio.endpoint,
    form.createRuleInput(
      { ...form.INITIAL_RULE_FORM, name: matched, trigger: 'pattern', pattern: PATTERN, description: `${prefix} made`, state: 'ENABLED' },
      bus,
    ),
    studio.signal,
  );
  const matchedDirect = await ruleDirect(ctx, seeded.port, bus, matched);
  expect(matchedDirect.EventBusName, 'the rule on that bus').toBe(bus);
  expect(matchedDirect.State, 'enabled').toBe(enabled);
  expect(JSON.parse(matchedDirect.EventPattern ?? 'null'), 'with that pattern').toEqual(JSON.parse(PATTERN));
  expect(matchedDirect.Description, 'and that description').toBe(`${prefix} made`);
  expect(matchedDirect.ScheduleExpression ?? '', 'and no schedule').toBe('');

  const rated = `${prefix}-rate`;
  await create.createRule(
    studio.endpoint,
    form.createRuleInput(
      { ...form.INITIAL_RULE_FORM, name: rated, trigger: 'schedule', scheduleKind: 'rate', rate: '5', unit: 'minute', state: 'DISABLED' },
      'default',
    ),
    studio.signal,
  );
  const ratedDirect = await ruleDirect(ctx, seeded.port, 'default', rated);
  expect(ratedDirect.EventBusName, 'the rule on default').toBe('default');
  expect(ratedDirect.State, 'disabled').toBe(disabled);
  expect(ratedDirect.ScheduleExpression, 'with the expression the form built').toBe(form.rateExpression('5', 'minute'));
  expect(ratedDirect.EventPattern ?? '', 'and no pattern').toBe('');

  const timed = `${prefix}-cron`;
  const cron = 'cron(0 12 * * ? *)';
  await create.createRule(
    studio.endpoint,
    form.createRuleInput(
      { ...form.INITIAL_RULE_FORM, name: timed, trigger: 'schedule', scheduleKind: 'cron', cron, state: 'DISABLED' },
      'default',
    ),
    studio.signal,
  );
  expect((await ruleDirect(ctx, seeded.port, 'default', timed)).ScheduleExpression, 'a cron expression: that expression').toBe(cron);

  await seeded.removeAll();
});

test('studio.events-request-rule-targets', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-targets');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await ruleApi(studio);
  const change = await ruleChangeApi(studio);
  const targets = await targetApi(studio);
  const form = await targetForm(studio);
  const sources = await targetSources(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const rule = await seeded.rule(bus, `${prefix}-rule`, { pattern: PATTERN });
  const queue = await seeded.queue(`${prefix}-q`);
  const fifo = await seeded.queue(`${prefix}-q.fifo`);
  const topic = await seeded.topic(`${prefix}-topic`);
  const groupName = `${prefix}-group`;
  const group = await seeded.logGroup(groupName);

  // The drafts as the target fields fill them: a resource is the option Studio's own list gives, a queue's ARN the
  // one `getTargetQueueArn` reads for the option's value.
  const queueDraft = async (id: string, url: string, more: Partial<TargetDraft>): Promise<TargetDraft> => {
    const resource = await optionOf(`the queue ${url}`, studio, sources.listTargetQueues, (option) => option.value === url);
    const arn = await sources.getTargetQueueArn(studio.endpoint, resource.value, studio.signal);
    return { ...form.emptyTarget(), id, kind: 'sqs', resource, queueArn: { url: resource.value, arn }, ...more };
  };
  const drafts: TargetDraft[] = [
    await queueDraft('matched', queue.url, {}),
    await queueDraft('grouped', fifo.url, { messageGroupId: 'group-1' }),
    {
      ...form.emptyTarget(),
      id: 'constant',
      kind: 'sns',
      resource: await optionOf('the topic', studio, sources.listTargetTopics, (option) => option.value === topic),
      inputKind: 'constant',
      input: '{"said":"constant"}',
    },
    {
      ...form.emptyTarget(),
      id: 'part',
      kind: 'logs',
      resource: await optionOf('the log group', studio, sources.listTargetLogGroups, (option) => option.label === groupName),
      inputKind: 'path',
      path: '$.detail',
    },
  ];
  const built = drafts.map((draft) => form.buildTarget(draft));
  expect(built.every((target) => target !== undefined), 'buildTarget builds each draft').toBe(true);
  const four = built as DirectTarget[];
  const expected: DirectTarget[] = [
    { Id: 'constant', Arn: topic, Input: '{"said":"constant"}' },
    { Id: 'grouped', Arn: fifo.arn, SqsParameters: { MessageGroupId: 'group-1' } },
    { Id: 'matched', Arn: queue.arn },
    { Id: 'part', Arn: group, InputPath: '$.detail' },
  ];

  await targets.putRuleTargets(studio.endpoint, bus, rule, four, studio.signal);
  expect(await targetsDirect(ctx, seeded.port, bus, rule), 'the emulator reports the four').toEqual(expected);

  const listed = await api.listRuleTargets(studio.endpoint, bus, rule, studio.signal);
  expect(listed, 'listRuleTargets: the same four as the emulator reports them, in its order').toEqual(
    await targetsInOrder(ctx, seeded.port, bus, rule),
  );
  expect(byId(listed), 'which are the four put').toEqual(expected);

  const added = form.buildTarget({ ...(await queueDraft('added', queue.url, {})), inputKind: 'path', path: '$.source' });
  expect(added, 'the Add target dialog builds one').toBeDefined();
  await targets.putRuleTargets(studio.endpoint, bus, rule, [added!], studio.signal);
  expect(await targetsDirect(ctx, seeded.port, bus, rule), 'one more: the emulator reports five').toEqual(
    byId([...expected, { Id: 'added', Arn: queue.arn, InputPath: '$.source' }]),
  );

  await change.removeRuleTarget(studio.endpoint, bus, rule, 'constant', studio.signal);
  expect(
    (await targetsDirect(ctx, seeded.port, bus, rule)).map((target) => target.Id),
    'one removed: the emulator reports the four others',
  ).toEqual(['added', 'grouped', 'matched', 'part']);
  expect(await topicReported(ctx, seeded.port, topic), 'and still reports the topic the removed target named').toBe(true);

  // Kinds the screen shows and cannot add.
  const shaped = await seeded.rule(bus, `${prefix}-shaped`, { pattern: PATTERN });
  const dead = await seeded.queue(`${prefix}-dead`);
  await seeded.targets(bus, shaped, [
    {
      Id: 'shaped',
      Arn: queue.arn,
      InputTransformer: { InputPathsMap: { source: '$.source' }, InputTemplate: '{"from": <source>}' },
      DeadLetterConfig: { Arn: dead.arn },
      RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 120 },
    },
  ]);
  const shapedDirect = await targetsInOrder(ctx, seeded.port, bus, shaped);
  const shapedRead = await api.listRuleTargets(studio.endpoint, bus, shaped, studio.signal);
  expect(shapedRead, 'a target of a transformer, a dead-letter queue and a retry policy: as the emulator reports it').toEqual(
    shapedDirect,
  );
  expect(shapedRead.length, 'one target').toBe(1);
  expect(shapedRead[0]?.InputTransformer?.InputPathsMap, "with the transformer's paths").toEqual({ source: '$.source' });
  expect(shapedRead[0]?.InputTransformer?.InputTemplate, 'its template').toBe('{"from": <source>}');
  expect(shapedRead[0]?.DeadLetterConfig?.Arn, "the dead-letter queue's ARN").toBe(dead.arn);
  expect(shapedRead[0]?.RetryPolicy, 'and the retry policy').toEqual({ MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 120 });

  await seeded.removeAll();
});

test('studio.events-request-switch-and-delete-a-rule', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-switch');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const change = await ruleChangeApi(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const queue = await seeded.queue(`${prefix}-q`);
  const topic = await seeded.topic(`${prefix}-topic`);
  const rule = await seeded.rule(bus, `${prefix}-rule`, { pattern: PATTERN });
  await seeded.targets(bus, rule, [
    { Id: 'queue', Arn: queue.arn },
    { Id: 'topic', Arn: topic },
  ]);
  const bare = await seeded.rule(bus, `${prefix}-bare`, { pattern: PATTERN });
  const off = await seeded.rule(bus, `${prefix}-off`, { pattern: PATTERN, disabled: true });
  const state = async (name: string) => (await ruleDirect(ctx, seeded.port, bus, name)).State;
  const enabled = await state(rule);
  const disabled = await state(off);
  expect(disabled, 'the emulator tells the two states apart').not.toBe(enabled);

  await change.setRuleEnabled(studio.endpoint, bus, rule, false, studio.signal);
  expect(await state(rule), 'false: the emulator reports the rule disabled').toBe(disabled);
  await change.setRuleEnabled(studio.endpoint, bus, rule, true, studio.signal);
  expect(await state(rule), 'true: enabled').toBe(enabled);

  expect((await targetsDirect(ctx, seeded.port, bus, rule)).length, 'the rule holds two targets').toBe(2);
  await change.deleteRule(studio.endpoint, bus, rule, studio.signal);
  expect(await rulesNamedDirect(ctx, seeded.port, bus, rule), 'the rule with two targets: the emulator lists none of that name').toEqual(
    [],
  );
  await change.deleteRule(studio.endpoint, bus, bare, studio.signal);
  expect(await rulesNamedDirect(ctx, seeded.port, bus, bare), 'the rule with no target: the same').toEqual([]);

  await seeded.removeAll();
});

test('studio.events-request-target-choices', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-choices');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const form = await targetForm(studio);
  const sources = await targetSources(studio);
  const queue = await seeded.queue(`${prefix}-q`);
  const fifo = await seeded.queue(`${prefix}-q.fifo`);
  const topic = await seeded.topic(`${prefix}-topic`);
  const groupName = `${prefix}-group`;
  const group = await seeded.logGroup(groupName);
  const all = async (list: typeof sources.listTargetQueues) =>
    (await everyPage((token) => list(studio.endpoint, token, studio.signal))).flat();

  const queues = (await all(sources.listTargetQueues)).filter((option) => option.label.startsWith(prefix));
  expect(
    [...queues].sort((a, b) => (a.label < b.label ? -1 : 1)).map((option) => ({ value: option.value, label: option.label })),
    'one option per queue made: its value the URL the emulator reports, its label the name it was made with (EB9)',
  ).toEqual([
    { value: queue.url, label: queue.name },
    { value: fifo.url, label: fifo.name },
  ]);
  for (const made of [queue, fifo]) {
    expect(
      await sources.getTargetQueueArn(studio.endpoint, made.url, studio.signal),
      `getTargetQueueArn of ${made.name}: the ARN the emulator reports`,
    ).toBe(made.arn);
  }
  const queueTarget = (name: string) => ({
    ...form.emptyTarget(),
    kind: 'sqs' as const,
    resource: queues.find((option) => option.label === name),
  });
  expect(form.isFifoTarget(queueTarget(fifo.name)), "the FIFO queue's option: a FIFO target (EB10)").toBe(true);
  expect(form.isFifoTarget(queueTarget(queue.name)), "the standard queue's: not").toBe(false);

  expect(
    (await all(sources.listTargetTopics)).filter((option) => option.value === topic).length,
    'an option whose value is the ARN the emulator reports for the topic',
  ).toBe(1);

  const groups = (await all(sources.listTargetLogGroups)).filter((option) => option.label === groupName);
  expect(groups.map((option) => option.value), "the log group's option: the ARN the emulator reports (EB9)").toEqual([group]);
  expect(groups[0]?.value.endsWith(':*'), 'with no :* after it').toBe(false);

  for (const [kind, list] of [
    ['sqs', sources.listTargetQueues],
    ['sns', sources.listTargetTopics],
    ['logs', sources.listTargetLogGroups],
  ] as const) {
    expect(
      await sources.targetChoiceSource(kind, studio.endpoint).read(studio.endpoint, '', undefined, studio.signal),
      `the read of targetChoiceSource of ${kind}: the first page of the list of that kind`,
    ).toEqual(await list(studio.endpoint, undefined, studio.signal));
  }

  await seeded.removeAll();
});

test('studio.events-request-send-an-event', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-send');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const send = await sendApi(studio);
  const form = await sendForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);

  const accepted = await send.putEvent(
    studio.endpoint,
    form.sendEntry(bus, { source: 'check.orders', detailType: 'Order placed', detail: '{"order":1}' }),
    studio.signal,
  );
  expect(accepted.kind, 'a detail of a JSON object: accepted (EB2)').toBe('accepted');
  if (accepted.kind !== 'accepted') throw new Error('unreachable');
  expect(accepted.id, 'with an event ID that is not empty').not.toBe('');

  // A shape no screen gives, for the reading EB2 alone (decisions.md, Plan decisions).
  const entry = { EventBusName: bus, Source: 'check.orders', DetailType: 'Order placed', Detail: 'no json' };
  const direct = (await eventsOk(ctx, seeded.port, 'PutEvents', { Entries: [entry] })).json;
  const failed = ((direct.Entries ?? []) as { ErrorCode?: string; ErrorMessage?: string }[])[0];
  if (failed?.ErrorCode === undefined) throw new EnvError('the emulator did not fail an entry whose detail is no JSON');
  expect(await send.putEvent(studio.endpoint, entry, studio.signal), 'a detail that is no JSON: refused, as the emulator gives it').toEqual({
    kind: 'refused',
    code: failed.ErrorCode,
    ...(failed.ErrorMessage === undefined ? {} : { message: failed.ErrorMessage }),
  });

  await seeded.removeAll();
});
