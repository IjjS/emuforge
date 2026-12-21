// Request checks of changing an EventBridge rule and its targets (issue 670, test-criteria/events.md, "Request
// checks"): `saveRule` (`rule-edit-api.ts`) with the forms `ruleEditForm` builds, a new rule's role and tags through
// `createRule`, `putRuleTargets` and `saveTarget` (`target-api.ts`) with the drafts of the new target fields,
// `testEventPattern` (`pattern-test-api.ts`) with the samples `sampleEvent` builds, the dead-letter choices
// (`standardQueueChoices`), and a rule's tags (`listResourceTags`, `saveBusTags`).
//
// Each check names what it makes with its own prefix and removes it when it ends (`EventsSeeded`). A pattern, an
// ARN, a state, a code or a tag a line compares is read from the emulator in the run.

import { EnvError } from './support/check';
import { expect, test, type StudioCode } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import {
  busApi,
  busSettingsApi,
  eventsOk,
  EventsSeeded,
  everyPage,
  patternTest,
  patternTestApi,
  queueTopicChoices,
  refusalDirect,
  ruleApi,
  ruleCreateApi,
  ruleDirect,
  ruleEditApi,
  ruleForm,
  rulesDirect,
  rulesNamedDirect,
  tags,
  tagsDirect,
  targetApi,
  targetForm,
  targetsDirect,
  targetSources,
  type DirectRule,
  type DirectTarget,
  type Page,
  type Refused,
  type RequestFailure,
  type StudioRule,
  type TargetDraft,
  type TargetResource,
} from './services/events/events-requests';

const PATTERN = JSON.stringify({ source: ['check.orders'] });

/** The rule `name` of `bus` as Studio's `getRule` reads it; fails the check when it reads none. */
async function readRule(studio: StudioCode, bus: string, name: string): Promise<StudioRule> {
  const read = await (await ruleApi(studio)).getRule(studio.endpoint, bus, name, studio.signal);
  if (read.kind !== 'found') throw new Error(`getRule did not find the rule ${name} of ${bus}`);
  return read.rule;
}

/** The failure a call of Studio's rejected with; fails the check when it did not reject with one. */
async function failureOf(call: Promise<unknown>, what: string): Promise<RequestFailure> {
  try {
    await call;
  } catch (error) {
    const failure = (error as Partial<Refused>).failure;
    if (failure !== undefined) return failure;
    throw new Error(`${what} rejected without a failure: ${String(error)}`);
  }
  throw new Error(`${what} was not refused`);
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

/** The targets of a rule, directly, by ID. */
const byId = (targets: DirectTarget[]) => [...targets].sort((a, b) => (a.Id < b.Id ? -1 : 1));

test('studio.events-request-edit-a-rule', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-edit');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { saveRule } = await ruleEditApi(studio);
  const { ruleEditForm } = await ruleForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const role = await seeded.role(`${prefix}-role`);
  const queue = await seeded.queue(`${prefix}-q`);
  const a = await seeded.rule(bus, 'a', {
    pattern: PATTERN,
    description: 'Rule A',
    role: role.arn,
    disabled: true,
    tags: { team: 'core' },
  });
  await seeded.targets(bus, a, [{ Id: 'to-q', Arn: queue.arn }]);
  const b = await seeded.rule(bus, 'b', { pattern: PATTERN, state: 'ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS' });
  const beforeA = await ruleDirect(ctx, port, bus, a);
  const beforeB = await ruleDirect(ctx, port, bus, b);
  const targetsA = await targetsDirect(ctx, port, bus, a);
  const tagsA = await tagsDirect(ctx, port, beforeA.Arn ?? '');
  expect(
    { state: beforeA.State, role: beforeA.RoleArn, targets: targetsA.length, tags: tagsA },
    'rule A, directly: disabled, with the role, one target and one tag',
  ).toEqual({ state: 'DISABLED', role: role.arn, targets: 1, tags: { team: 'core' } });
  expect(beforeB.State, 'rule B, directly, with the state sent').toBe('ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS');

  // A pattern of several lines and odd spacing, kept byte for byte (A1).
  const pattern = '{\n   "source" :  [ "check.orders" ],\n\t"detail-type":["placed"]  \n}';
  const formA = { ...ruleEditForm(await readRule(studio, bus, a)), pattern, description: '', role: undefined };
  expect(await saveRule(studio.endpoint, bus, a, formA, studio.signal), 'A: saved').toEqual({ kind: 'saved' });
  const savedA = await ruleDirect(ctx, port, bus, a);
  expect(
    { pattern: savedA.EventPattern, description: savedA.Description, role: savedA.RoleArn, state: savedA.State },
    'A, directly: the pattern byte for byte, no description, no role, its state',
  ).toEqual({ pattern, description: undefined, role: undefined, state: beforeA.State });
  expect(await targetsDirect(ctx, port, bus, a), "A's target, directly, as before").toEqual(targetsA);
  expect(await tagsDirect(ctx, port, beforeA.Arn ?? ''), "A's tag, directly, as before").toEqual(tagsA);

  const formB = { ...ruleEditForm(await readRule(studio, bus, b)), description: `${prefix} another` };
  expect(await saveRule(studio.endpoint, bus, b, formB, studio.signal), 'B: saved').toEqual({ kind: 'saved' });
  const savedB = await ruleDirect(ctx, port, bus, b);
  expect(
    { description: savedB.Description, pattern: savedB.EventPattern, state: savedB.State },
    'B, directly: the description, its pattern byte for byte and its state as before',
  ).toEqual({ description: `${prefix} another`, pattern: beforeB.EventPattern, state: beforeB.State });

  const roleAgain = { ...ruleEditForm(await readRule(studio, bus, a)), role: { name: role.name, arn: role.arn } };
  expect(await saveRule(studio.endpoint, bus, a, roleAgain, studio.signal), 'A with the role: saved').toEqual({
    kind: 'saved',
  });
  expect((await ruleDirect(ctx, port, bus, a)).RoleArn, "A, directly, with the role's ARN").toBe(role.arn);

  await seeded.removeAll();
});

test('studio.events-request-edit-a-rule-schedule', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-sched');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { saveRule } = await ruleEditApi(studio);
  const { ruleEditForm, rateExpression } = await ruleForm(studio);
  const bus = 'default';
  const r = await seeded.rule(bus, `${prefix}-r`, { schedule: 'rate(5 minutes)' });
  const c = await seeded.rule(bus, `${prefix}-c`, { schedule: 'cron(0 12 * * ? *)' });
  const pr = await seeded.rule(bus, `${prefix}-p`, { pattern: PATTERN });
  const t = await seeded.rule(bus, `${prefix}-t`, { pattern: PATTERN, schedule: 'rate(1 hour)' });

  const formR = ruleEditForm(await readRule(studio, bus, r));
  const cStored = await ruleDirect(ctx, port, bus, c);
  const formC = ruleEditForm(await readRule(studio, bus, c));
  expect(
    { trigger: formR.trigger, kind: formR.scheduleKind, rate: formR.rate, unit: formR.unit },
    'R: "Fixed rate" of 5 "Minutes"',
  ).toEqual({ trigger: 'schedule', kind: 'rate', rate: '5', unit: 'minute' });
  expect(
    { trigger: formC.trigger, kind: formC.scheduleKind, cron: formC.cron },
    'C: "Cron expression" with the expression as stored',
  ).toEqual({ trigger: 'schedule', kind: 'cron', cron: cStored.ScheduleExpression });

  expect(
    await saveRule(studio.endpoint, bus, r, { ...formR, rate: '2', unit: 'hour' }, studio.signal),
    'R at 2 hours: saved',
  ).toEqual({ kind: 'saved' });
  const savedR = await ruleDirect(ctx, port, bus, r);
  expect(
    { schedule: savedR.ScheduleExpression, pattern: savedR.EventPattern },
    'R, directly: the expression rateExpression gives for 2 hours, no pattern',
  ).toEqual({ schedule: rateExpression('2', 'hour'), pattern: undefined });

  const cron = 'cron(15 10 * * ? *)';
  const formP = { ...ruleEditForm(await readRule(studio, bus, pr)), trigger: 'schedule' as const, scheduleKind: 'cron' as const, cron };
  expect(await saveRule(studio.endpoint, bus, pr, formP, studio.signal), 'P with a schedule: saved').toEqual({
    kind: 'saved',
  });
  const savedP = await ruleDirect(ctx, port, bus, pr);
  expect(
    { schedule: savedP.ScheduleExpression, pattern: savedP.EventPattern },
    'P, directly: that expression, no pattern',
  ).toEqual({ schedule: cron, pattern: undefined });

  const beforeT = await ruleDirect(ctx, port, bus, t);
  const formT = ruleEditForm(await readRule(studio, bus, t));
  expect(formT.trigger, 'T: "Event pattern and schedule"').toBe('both');
  expect(
    await saveRule(studio.endpoint, bus, t, { ...formT, description: `${prefix} both` }, studio.signal),
    'T: saved',
  ).toEqual({ kind: 'saved' });
  const savedT = await ruleDirect(ctx, port, bus, t);
  expect(
    { pattern: savedT.EventPattern, schedule: savedT.ScheduleExpression, description: savedT.Description },
    'T, directly: its pattern and schedule as before, the new description',
  ).toEqual({ pattern: beforeT.EventPattern, schedule: beforeT.ScheduleExpression, description: `${prefix} both` });

  await seeded.removeAll();
});

test('studio.events-request-edit-a-deleted-rule', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-gone');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { saveRule } = await ruleEditApi(studio);
  const { ruleEditForm } = await ruleForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const queue = await seeded.queue(`${prefix}-q`);
  const rule = await seeded.rule(bus, 'gone', { pattern: PATTERN, tags: { team: 'core' } });
  await seeded.targets(bus, rule, [{ Id: 'to-q', Arn: queue.arn }]);
  const form = { ...ruleEditForm(await readRule(studio, bus, rule)), description: `${prefix} another` };
  await eventsOk(ctx, port, 'RemoveTargets', { Rule: rule, EventBusName: bus, Ids: ['to-q'] });
  await eventsOk(ctx, port, 'DeleteRule', { Name: rule, EventBusName: bus });
  expect(await rulesNamedDirect(ctx, port, bus, rule), 'the rule is gone, directly').toEqual([]);

  const saved = await saveRule(studio.endpoint, bus, rule, form, studio.signal);
  expect(saved.kind, 'gone, nothing saved').toBe('gone');
  expect(await rulesNamedDirect(ctx, port, bus, rule), 'afterwards no rule of that name on the bus, directly').toEqual([]);

  await seeded.removeAll();
});

test('studio.events-request-edit-a-rule-refused', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-refuse');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { saveRule } = await ruleEditApi(studio);
  const { ruleEditForm, editRuleInput, ruleRefusalField } = await ruleForm(studio);
  const bus = 'default';
  const rule = await seeded.rule(bus, `${prefix}-r`, { pattern: PATTERN });
  const before = await ruleDirect(ctx, port, bus, rule);
  const read = await readRule(studio, bus, rule);

  const cases: { what: string; form: Parameters<typeof saveRule>[3]; field: 'pattern' | 'schedule' }[] = [
    { what: 'the pattern `{}`', form: { ...ruleEditForm(read), pattern: '{}' }, field: 'pattern' },
    {
      what: 'a cron expression of five fields',
      form: { ...ruleEditForm(read), trigger: 'schedule', scheduleKind: 'cron', cron: 'cron(0 12 * * ?)' },
      field: 'schedule',
    },
  ];
  for (const { what, form, field } of cases) {
    const input = editRuleInput(form, bus, rule, read);
    const direct = await refusalDirect(ctx, port, 'PutRule', input);
    const failure = await failureOf(saveRule(studio.endpoint, bus, rule, form, studio.signal), `saveRule with ${what}`);
    expect(
      { operation: failure.operation, code: failure.code },
      `${what}: refused, naming PutRule, with the code the emulator gives directly`,
    ).toEqual({ operation: 'PutRule', code: direct.code });
    expect(ruleRefusalField(failure, input), `${what}: ruleRefusalField`).toBe(field);
    expect(await ruleDirect(ctx, port, bus, rule), `${what}: the rule, directly, exactly as before`).toEqual(before);
  }

  await seeded.removeAll();
});

test('studio.events-request-create-a-rule-with-role-and-tags', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-create');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { createRule } = await ruleCreateApi(studio);
  const form = await ruleForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const role = await seeded.role(`${prefix}-role`);
  const given = [
    { key: 'team', value: 'core' },
    { key: 'env', value: '' },
  ];

  const made: { bus: string; name: string }[] = [
    { bus, name: 'with-both' },
    { bus: 'default', name: `${prefix}-with-both` },
  ];
  for (const each of made) {
    await createRule(
      studio.endpoint,
      form.createRuleInput(
        { ...form.INITIAL_RULE_FORM, name: each.name, pattern: PATTERN, role: { name: role.name, arn: role.arn }, tags: given },
        each.bus,
      ),
      studio.signal,
    );
    const rule = await ruleDirect(ctx, port, each.bus, each.name);
    expect(rule.RoleArn, `${each.name} on ${each.bus}: the role's ARN, directly`).toBe(role.arn);
    expect(await tagsDirect(ctx, port, rule.Arn ?? ''), `${each.name} on ${each.bus}: exactly the two tags`).toEqual({
      team: 'core',
      env: '',
    });
  }

  await createRule(
    studio.endpoint,
    form.createRuleInput({ ...form.INITIAL_RULE_FORM, name: 'plain', pattern: PATTERN }, bus),
    studio.signal,
  );
  const plain = await ruleDirect(ctx, port, bus, 'plain');
  expect(plain.RoleArn, 'with no role: no role, directly').toBeUndefined();
  expect(await tagsDirect(ctx, port, plain.Arn ?? ''), 'with no tag: no tag, directly').toEqual({});

  await seeded.removeAll();
});

test('studio.events-request-add-targets-with-settings', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-add');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const targets = await targetApi(studio);
  const form = await targetForm(studio);
  const sources = await targetSources(studio);
  const { standardQueueChoices } = await queueTopicChoices(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const rule = await seeded.rule(bus, 'with-settings', { pattern: PATTERN });
  const role = await seeded.role(`${prefix}-role`);
  const queue = await seeded.queue(`${prefix}-q`);
  const dead = await seeded.queue(`${prefix}-dlq`);

  const choices = standardQueueChoices(studio.endpoint);
  const offered = (await everyPage((token) => choices.read(studio.endpoint, '', token, studio.signal)))
    .flat()
    .filter((choice) => choice.name === dead.name);
  expect(offered.length, 'the dead-letter queue: one choice').toBe(1);
  const deadLetter = { arn: offered[0]!.arn, label: offered[0]!.name };

  const resource = await optionOf(`the queue ${queue.url}`, studio, sources.listTargetQueues, (o) => o.value === queue.url);
  const arn = await sources.getTargetQueueArn(studio.endpoint, resource.value, studio.signal);
  const draft = (id: string, more: Partial<TargetDraft>): TargetDraft => ({
    ...form.emptyTarget(),
    id,
    kind: 'sqs',
    resource,
    queueArn: { url: resource.value, arn },
    ...more,
  });
  const drafts = [
    draft('shaped', {
      inputKind: 'transformed',
      paths: [
        { key: 0, name: 'n', path: '$.detail.n' },
        { key: 1, name: 'm', path: '$.detail.m' },
      ],
      template: '{"text": "n is <n>", "m": <m>}',
    }),
    draft('kept', { deadLetter, retryAttempts: '3', eventAge: '600' }),
    draft('aged', { eventAge: '60' }),
    draft('roled', { role: { name: role.name, arn: role.arn } }),
  ];
  const built = drafts.map((each) => form.buildTarget(each));
  expect(built.every((target) => target !== undefined), 'buildTarget builds each draft').toBe(true);
  const four = built as DirectTarget[];
  await targets.putRuleTargets(studio.endpoint, bus, rule, four, studio.signal);

  const listed = await targetsDirect(ctx, port, bus, rule);
  expect(listed, 'the four targets, directly, exactly as built, member by member').toEqual(byId(four));
  expect(
    listed.filter((target) => target.RetryPolicy !== undefined).map((target) => target.Id),
    'a RetryPolicy only on the targets given a number',
  ).toEqual(['aged', 'kept']);
  expect(
    listed.find((target) => target.Id === 'kept')?.DeadLetterConfig?.Arn,
    "the dead-letter queue's ARN as the emulator gives it",
  ).toBe(dead.arn);

  await seeded.removeAll();
});

test('studio.events-request-edit-a-target', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-tgt');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const targets = await targetApi(studio);
  const rules = await ruleApi(studio);
  const form = await targetForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const rule = await seeded.rule(bus, 'edited', { pattern: PATTERN });
  const fifo = await seeded.queue(`${prefix}-f.fifo`);
  const standard = await seeded.queue(`${prefix}-s`);
  const dead = await seeded.queue(`${prefix}-dlq`);
  const role = await seeded.role(`${prefix}-role`);
  // Only target configuration is exercised. No stream or delivery is needed.
  const [, partition, , region, account] = standard.arn.split(':');
  const initial: DirectTarget[] = [
    {
      Id: 'f',
      Arn: fifo.arn,
      SqsParameters: { MessageGroupId: 'group-1' },
      InputTransformer: { InputPathsMap: { d: '$.detail' }, InputTemplate: '"x"' },
      RetryPolicy: {},
    },
    {
      Id: 's',
      Arn: standard.arn,
      Input: '{"k":1}',
      DeadLetterConfig: { Arn: dead.arn },
      RetryPolicy: { MaximumRetryAttempts: 3 },
      RoleArn: role.arn,
    },
    {
      Id: 'k',
      Arn: `arn:${partition}:kinesis:${region}:${account}:stream/${prefix}-stream`,
      RoleArn: role.arn,
      KinesisParameters: { PartitionKeyPath: '$.id' },
    },
  ];
  await seeded.targets(bus, rule, initial);
  const before = await targetsDirect(ctx, port, bus, rule);
  expect(before, 'all three targets as seeded, including the partition path outside the form').toEqual(byId(initial));
  const [beforeF, beforeK, beforeS] = before;
  if (!beforeF || !beforeK || !beforeS) throw new EnvError('the emulator did not list the three targets put');

  const read = await rules.listRuleTargets(studio.endpoint, bus, rule, studio.signal);
  const f = read.find((target) => target.Id === 'f');
  const s = read.find((target) => target.Id === 's');
  const k = read.find((target) => target.Id === 'k');
  if (!f || !s || !k) throw new Error('listRuleTargets did not read the three targets');
  expect(form.isFifoTargetArn(f), 'isFifoTargetArn of F: true').toBe(true);
  expect(form.isFifoTargetArn(s), 'isFifoTargetArn of S: false').toBe(false);

  const draftF = { ...form.targetDraftFrom(f), messageGroupId: 'group-2', retryAttempts: '5' };
  expect(await targets.saveTarget(studio.endpoint, bus, rule, draftF, studio.signal), 'F: saved').toEqual({
    kind: 'saved',
  });
  const afterF: DirectTarget = {
    ...beforeF,
    SqsParameters: { ...beforeF.SqsParameters, MessageGroupId: 'group-2' },
    RetryPolicy: { MaximumRetryAttempts: 5 },
  };
  expect(await targetsDirect(ctx, port, bus, rule), 'F keeps its transformer, K and S unchanged').toEqual([
    afterF, beforeK, beforeS,
  ]);

  const draftS = {
    ...form.targetDraftFrom(s),
    inputKind: 'path' as const,
    path: '$.detail',
    deadLetter: undefined,
    retryAttempts: '',
    eventAge: '',
    role: undefined,
  };
  expect(await targets.saveTarget(studio.endpoint, bus, rule, draftS, studio.signal), 'S: saved').toEqual({
    kind: 'saved',
  });
  const afterS = { Id: 's', Arn: beforeS.Arn, InputPath: '$.detail' };
  expect(await targetsDirect(ctx, port, bus, rule), 'S keeps only its identity and path, F and K unchanged').toEqual([
    afterF, beforeK, afterS,
  ]);

  const draftK = { ...form.targetDraftFrom(k), retryAttempts: '5' };
  expect(await targets.saveTarget(studio.endpoint, bus, rule, draftK, studio.signal), 'K: saved').toEqual({
    kind: 'saved',
  });
  expect(await targetsDirect(ctx, port, bus, rule), 'K keeps its partition path and role, both queue edits remain').toEqual([
    afterF,
    { ...beforeK, RetryPolicy: { MaximumRetryAttempts: 5 } },
    afterS,
  ]);

  await seeded.removeAll();
});

test('studio.events-request-edit-a-removed-target', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-rmtgt');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const targets = await targetApi(studio);
  const rules = await ruleApi(studio);
  const form = await targetForm(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const rule = await seeded.rule(bus, 'two', { pattern: PATTERN });
  const queue = await seeded.queue(`${prefix}-q`);
  await seeded.targets(bus, rule, [
    { Id: 'stays', Arn: queue.arn },
    { Id: 'leaves', Arn: queue.arn },
  ]);
  const read = await rules.listRuleTargets(studio.endpoint, bus, rule, studio.signal);
  const leaves = read.find((target) => target.Id === 'leaves');
  if (leaves === undefined) throw new Error('listRuleTargets did not read the target `leaves`');
  await eventsOk(ctx, port, 'RemoveTargets', { Rule: rule, EventBusName: bus, Ids: ['leaves'] });
  const others = await targetsDirect(ctx, port, bus, rule);
  expect(others.map((target) => target.Id), 'the other target alone, directly').toEqual(['stays']);

  const draft = { ...form.targetDraftFrom(leaves), inputKind: 'constant' as const, input: '{"k":2}' };
  expect(await targets.saveTarget(studio.endpoint, bus, rule, draft, studio.signal), 'gone, nothing saved').toEqual({
    kind: 'gone',
  });
  expect(await targetsDirect(ctx, port, bus, rule), 'only the other target, directly, as before').toEqual(others);

  await seeded.removeAll();
});

test('studio.events-request-test-a-pattern', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-test');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { testEventPattern } = await patternTestApi(studio);
  const { sampleEvent } = await patternTest(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const pattern = '{"source": ["shop"], "detail-type": ["order"], "detail": {"n": [{"numeric": [">", 5]}]}}';
  const name = await seeded.rule(bus, 'numbers', { pattern });
  const before = await ruleDirect(ctx, port, bus, name);
  const rule = await readRule(studio, bus, name);
  const stored = rule.EventPattern ?? '';
  const withDetail = (sample: string, detail: object) =>
    JSON.stringify({ ...(JSON.parse(sample) as Record<string, unknown>), detail });

  const sample = sampleEvent(stored, rule.Arn, new Date(), `${prefix}-1`);
  expect(
    await testEventPattern(studio.endpoint, stored, withDetail(sample, { n: 7 }), studio.signal),
    'the sample with `detail` `{"n": 7}`: matches',
  ).toEqual({ kind: 'matches' });
  expect(
    await testEventPattern(studio.endpoint, stored, withDetail(sample, { n: 3 }), studio.signal),
    'the same sample with `detail` `{"n": 3}`: does not match',
  ).toEqual({ kind: 'does-not-match' });

  const account = (rule.Arn ?? '').split(':')[4];
  expect(account, "the rule's account, as its ARN gives it").toBeTruthy();
  const ofAccount = JSON.stringify({ account: [account] });
  expect(
    await testEventPattern(
      studio.endpoint,
      ofAccount,
      sampleEvent(ofAccount, rule.Arn, new Date(), `${prefix}-2`),
      studio.signal,
    ),
    "a pattern of the rule's account: the sample's account is the rule's, it matches",
  ).toEqual({ kind: 'matches' });

  expect(await ruleDirect(ctx, port, bus, name), 'the rule, directly, exactly as before').toEqual(before);
  expect(
    (await rulesDirect(ctx, port, bus)).map((each: DirectRule) => each.Name),
    'no other rule on the bus, directly',
  ).toEqual([name]);

  await seeded.removeAll();
});

test('studio.events-request-test-a-pattern-refused', async ({ ctx, studio }) => {
  const port = ctx.emulatorPort;
  const { testEventPattern } = await patternTestApi(studio);
  const { sampleEvent, checkTesterTexts } = await patternTest(studio);
  const prefix = checkPrefix(ctx, 'ev-rq-testno');
  // A sample as the tester builds it for a rule of an account and a region; nothing is made.
  const arn = 'arn:aws:events:us-east-1:123456789012:rule/example';
  const pattern = '{"source": ["shop"]}';
  const sample = sampleEvent(pattern, arn, new Date(), `${prefix}-1`);
  const yesterday = JSON.stringify({ ...(JSON.parse(sample) as Record<string, unknown>), time: 'yesterday' });

  const cases = [
    { what: 'the pattern `{}`', pattern: '{}', event: sample, field: 'pattern' as const },
    { what: 'a sample whose `time` is `yesterday`', pattern, event: yesterday, field: 'event' as const },
  ];
  for (const each of cases) {
    const direct = await refusalDirect(ctx, port, 'TestEventPattern', { EventPattern: each.pattern, Event: each.event });
    const result = await testEventPattern(studio.endpoint, each.pattern, each.event, studio.signal);
    expect(
      result.kind === 'refused'
        ? { kind: result.kind, field: result.field, operation: result.failure.operation, code: result.failure.code }
        : result,
      `${each.what}: refused at the ${each.field}, naming TestEventPattern, with the code the emulator gives directly`,
    ).toEqual({ kind: 'refused', field: each.field, operation: 'TestEventPattern', code: direct.code });
    expect(checkTesterTexts(each.pattern, each.event), `${each.what}: passes the tester's own checks`).toEqual({});
  }
});

test('studio.events-request-dead-letter-queue-choices', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-dlq');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const { standardQueueChoices } = await queueTopicChoices(studio);
  const first = await seeded.queue(`${prefix}-a`);
  const second = await seeded.queue(`${prefix}-b`);
  const fifo = await seeded.queue(`${prefix}-c.fifo`);

  const choices = standardQueueChoices(studio.endpoint);
  const read = (await everyPage((token) => choices.read(studio.endpoint, '', token, studio.signal))).flat();
  const ours = read.filter((choice) => choice.name.startsWith(prefix)).sort((a, b) => (a.name < b.name ? -1 : 1));
  expect(ours, 'the two standard queues, each with its name and the ARN GetQueueAttributes gives').toEqual([
    { arn: first.arn, name: first.name },
    { arn: second.arn, name: second.name },
  ]);
  expect(read.some((choice) => choice.arn === fifo.arn), 'not the FIFO queue').toBe(false);

  await seeded.removeAll();
});

test('studio.events-request-change-rule-tags', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'ev-rq-tags');
  const seeded = new EventsSeeded(ctx, ctx.emulatorPort, prefix);
  const port = seeded.port;
  const { listResourceTags } = await busApi(studio);
  const { saveBusTags } = await busSettingsApi(studio);
  const { tagChanges } = await tags(studio);
  const bus = `${prefix}-bus`;
  await seeded.bus(bus);
  const x = await seeded.rule(bus, 'x', { pattern: PATTERN });
  const y = await seeded.rule('default', `${prefix}-y`, { pattern: PATTERN });
  const xArn = (await readRule(studio, bus, x)).Arn ?? '';
  const yArn = (await readRule(studio, 'default', y)).Arn ?? '';
  await seeded.tag(xArn, { a: '1', b: '2' });

  const direct = await tagsDirect(ctx, port, xArn);
  expect(direct, 'X, directly: a=1, b=2').toEqual({ a: '1', b: '2' });
  expect(await listResourceTags(studio.endpoint, xArn, studio.signal), "listResourceTags of X's ARN").toEqual(direct);

  await saveBusTags(studio.endpoint, xArn, tagChanges({ a: '1', b: '2' }, { b: '3', c: '' }), studio.signal);
  expect(await tagsDirect(ctx, port, xArn), 'X, directly: exactly b=3, c= (empty)').toEqual({ b: '3', c: '' });

  await saveBusTags(studio.endpoint, yArn, tagChanges({}, { team: 'core' }), studio.signal);
  expect(await tagsDirect(ctx, port, yArn), 'Y, directly: exactly team=core').toEqual({ team: 'core' });
  expect(await tagsDirect(ctx, port, xArn), 'X, directly, as after the previous step').toEqual({ b: '3', c: '' });

  await seeded.removeAll();
});
