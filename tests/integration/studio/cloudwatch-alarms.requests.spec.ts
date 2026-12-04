// Request checks of CloudWatch's alarms (issue 741, test-criteria/cloudwatch.md, "Request scenarios of CloudWatch",
// the file of `alarms-api.ts`, `alarm-page-api.ts`, `try-api.ts`, `delete-api.ts` and `tags-api.ts`; readings CW1,
// CW2, CW5, CW6, CW9, CW12, CW13). Each check names what it makes with its own prefix and removes it when it ends
// (`CloudWatchSeeded`). A state, an order or a member a line compares is read from the emulator in the run; Studio's
// page size is read from the request Studio's code sent (`support/sent-bodies.ts`), no module exports it.
//
// Ids: `studio.cloudwatch-request-list-alarms`, `studio.cloudwatch-request-list-alarms-pages`,
// `studio.cloudwatch-request-read-an-alarm`, `studio.cloudwatch-request-alarm-history`,
// `studio.cloudwatch-request-try-an-alarm`, `studio.cloudwatch-request-tags-and-delete`.

import { EnvError, type Ctx } from './support/check';
import { expect, test } from './support/request-check';
import { sentBodies, sentNumber } from './support/sent-bodies';
import { checkPrefix } from './support/service-screens';
import {
  alarmDirect,
  alarmEdit,
  alarmModule,
  alarmPageApi,
  alarmsApi,
  alarmsDirect,
  alarmsGiveToken,
  cloudwatchFormat,
  CloudWatchSeeded,
  comparable,
  cwOk,
  deleteApi,
  everyPage,
  firstState,
  historyDirect,
  historyGivesToken,
  metricAlarmDirect,
  namesOf,
  oneAlarmDirect,
  sameItems,
  STUDIO_STATES,
  tagsApi,
  tagsDirect,
  tagsOf,
  tryApi,
  type StudioAlarm,
} from './services/cloudwatch/cloudwatch-requests';

/** The most alarms, or states set, a check makes before it gives up on a second page. */
const MOST_MADE = 200;

/** One of Studio's three states that is none of `not`. */
function another(...not: (string | undefined)[]): string {
  const state = STUDIO_STATES.find((candidate) => !not.includes(candidate));
  if (state === undefined) throw new Error(`no state of Studio's three is left beside ${not.join(', ')}`);
  return state;
}

/** The state the emulator reports for the one alarm `name`, asked directly. */
async function stateDirect(ctx: Ctx, port: number, name: string): Promise<string | undefined> {
  return (await oneAlarmDirect(ctx, port, name)).StateValue;
}

test('studio.cloudwatch-request-list-alarms', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-list');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await alarmsApi(studio);
  const format = await cloudwatchFormat(studio);
  const metric = await seeded.metricAlarm(`${prefix}-a-metric`, { TreatMissingData: 'ignore', Statistic: 'SampleCount' });
  const log = await seeded.logAlarm(`${prefix}-c-log`, `${prefix}/group`);
  // The rule names the log alarm, whose state nothing in this check sets.
  const composite = await seeded.compositeAlarm(`${prefix}-b-composite`, `ALARM("${log}")`);
  const first = await firstState(ctx, seeded.port, metric);
  // A state other than OK for the metric alarm: Studio's word for OK is the raw value.
  const metricState = another(first, 'OK');
  await seeded.setState(metric, metricState);
  await seeded.setState(composite, another(metricState));
  const compositeState = await stateDirect(ctx, seeded.port, composite);
  expect(await stateDirect(ctx, seeded.port, metric), 'Given: the metric alarm reports the state set').toBe(metricState);
  expect(compositeState, 'Given: the composite alarm reports another state').not.toBe(metricState);

  const direct = await alarmsDirect(ctx, seeded.port, prefix);
  const expected = [
    ...direct.metric.map((alarm) => ({ type: 'metric', alarm })),
    ...direct.composite.map((alarm) => ({ type: 'composite', alarm })),
    ...direct.log.map((alarm) => ({ type: 'log', alarm })),
  ]
    .map(({ type, alarm }) => ({ name: alarm.AlarmName, arn: alarm.AlarmArn, type, state: alarm.StateValue }))
    .sort((x, y) => (x.name < y.name ? -1 : 1));
  const shape = (alarms: StudioAlarm[]) =>
    alarms.map(({ type, data }) => ({ name: data.AlarmName, arn: data.AlarmArn, type, state: data.StateValue }));
  const names = (alarms: StudioAlarm[]) => alarms.map(({ data }) => data.AlarmName);

  const listed = await api.listAlarms(studio.endpoint, { prefix }, undefined, studio.signal);
  expect(expected.map(({ name }) => name), 'Given: the emulator reports the three').toEqual([metric, composite, log]);
  expect(shape(listed.items), 'with the prefix: the three, by name, with the ARN, type and state the emulator reports').toEqual(expected);

  const ofMetric = names((await api.listAlarms(studio.endpoint, { prefix, state: metricState }, undefined, studio.signal)).items);
  expect(ofMetric, "with the metric alarm's state: the metric alarm").toContain(metric);
  expect(ofMetric, 'and not the composite one').not.toContain(composite);
  const ofComposite = names((await api.listAlarms(studio.endpoint, { prefix, state: compositeState }, undefined, studio.signal)).items);
  expect(ofComposite, "with the composite alarm's state: the composite alarm").toContain(composite);
  expect(ofComposite, 'and not the metric one').not.toContain(metric);

  const otherCase = prefix.toUpperCase();
  expect(otherCase, 'Given: the prefix has another case').not.toBe(prefix);
  expect((await api.listAlarms(studio.endpoint, { prefix: otherCase }, undefined, studio.signal)).items, 'with the prefix in the other case: no alarm').toEqual([]);

  const every = names((await everyPage((token) => api.listAlarms(studio.endpoint, {}, token, studio.signal))).flat());
  for (const name of [metric, composite, log]) expect(every.filter((given) => given === name).length, `no prefix, every page: ${name} once`).toBe(1);

  const given = direct.metric[0]!;
  for (const [what, raw, word] of [
    ['alarmStateText', given.StateValue, format.alarmStateText(given.StateValue)],
    ['comparisonText', given.ComparisonOperator, format.comparisonText(given.ComparisonOperator)],
    ['statisticText', given.Statistic, format.statisticText(given.Statistic)],
  ] as const) {
    expect(raw, `Given: the emulator reports a value for ${what}`).toBeTruthy();
    expect(word.trim(), `${what}: a word (CW9)`).not.toBe('');
    expect(word, `${what}: not the raw value (CW9)`).not.toBe(raw);
  }
});

test('studio.cloudwatch-request-list-alarms-pages', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-pages');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await alarmsApi(studio);
  const sent = sentBodies(ctx);
  await api.listAlarms(studio.endpoint, { prefix }, undefined, studio.signal);
  const size = sentNumber(sent, 'DescribeAlarms', 'MaxRecords');
  const made: string[] = [];
  const make = async () => {
    made.push(await seeded.metricAlarm(`${prefix}-${String(made.length).padStart(3, '0')}`));
  };
  await make();
  while (!(await alarmsGiveToken(ctx, seeded.port, prefix, size))) {
    if (made.length >= MOST_MADE) throw new EnvError(`a direct DescribeAlarms of ${String(size)} gives no token after ${String(MOST_MADE)} alarms`);
    await make();
  }
  // Should the emulator give a token for a list that ends with the page, one more alarm is on the second page.
  await make();

  const pages = await everyPage((token) => api.listAlarms(studio.endpoint, { prefix }, token, studio.signal));
  expect(pages[0]?.length, "no token: as many alarms as Studio's page size").toBe(size);
  expect(pages.length, 'and a token').toBeGreaterThan(1);
  const first = new Set(pages[0]!.map(({ data }) => data.AlarmName));
  expect(pages[1]!.length, 'the second page holds an alarm').toBeGreaterThan(0);
  expect(pages[1]!.filter(({ data }) => first.has(data.AlarmName)), 'the second page holds no alarm of the first').toEqual([]);
  const listed = pages.flat().map(({ data }) => data.AlarmName);
  for (const name of made) expect(listed.filter((given) => given === name).length, `${name} is given once`).toBe(1);
});

/** The members a line of `read-an-alarm` names for each type, compared whole one by one. */
const WHOLE: Record<StudioAlarm['type'], string[]> = {
  metric: ['AlarmDescription', 'Namespace', 'MetricName', 'Dimensions', 'ExtendedStatistic', 'Period', 'Unit', 'EvaluationPeriods', 'DatapointsToAlarm', 'Threshold', 'ComparisonOperator', 'TreatMissingData', 'AlarmActions', 'StateValue'],
  'metric-math': ['Metrics', 'EvaluationPeriods', 'Threshold', 'ComparisonOperator'],
  composite: ['AlarmRule'],
  log: ['ScheduledQueryConfiguration'],
};

test('studio.cloudwatch-request-read-an-alarm', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-read');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await alarmsApi(studio);
  const pageApi = await alarmPageApi(studio);
  const { isEditableAlarm } = await alarmModule(studio);
  const { alarmEditValues } = await alarmEdit(studio);
  const topic = await seeded.topic(`${prefix}-topic`);
  const metric = await seeded.metricAlarm(`${prefix}-metric`, {
    AlarmDescription: 'read whole',
    Dimensions: [{ Name: 'Service', Value: 'api' }],
    Statistic: undefined,
    ExtendedStatistic: 'p90',
    Unit: 'Count',
    EvaluationPeriods: 3,
    DatapointsToAlarm: 2,
    TreatMissingData: 'notBreaching',
    AlarmActions: [topic],
    Tags: [
      { Key: 'a', Value: '1' },
      { Key: 'empty', Value: '' },
    ],
  });
  const math = await seeded.mathAlarm(`${prefix}-math`);
  const composite = await seeded.compositeAlarm(`${prefix}-composite`, `ALARM("${metric}")`);
  const log = await seeded.logAlarm(`${prefix}-log`, `${prefix}/group`);
  const plain = await seeded.metricAlarm(`${prefix}-plain`);
  const unusual = [`${prefix}-two  spaces`, `${prefix}-line\nfeed`, `${prefix}-\u{1F600}`];
  for (const name of unusual) await seeded.metricAlarm(name);

  const read = async (name: string): Promise<StudioAlarm> => {
    const alarm = await api.readAlarm(studio.endpoint, name, studio.signal);
    if (alarm === undefined) throw new Error(`readAlarm gave no alarm for ${JSON.stringify(name)}`);
    return alarm;
  };
  for (const [name, type] of [
    [metric, 'metric'],
    [math, 'metric-math'],
    [composite, 'composite'],
    [log, 'log'],
  ] as const) {
    const alarm = await read(name);
    expect(alarm.type, `${name}: an alarm of the type ${type}`).toBe(type);
    // Every member Studio's read holds is the emulator's; a member the API's model does not know cannot be read.
    const direct = await oneAlarmDirect(ctx, seeded.port, name);
    expect(comparable(direct), `${name}: every member read is as the emulator reports it`).toMatchObject(comparable(alarm.data) as Record<string, unknown>);
    const unread = Object.keys(direct).filter((member) => !(member in alarm.data));
    ctx.log(`${name}: members of the direct answer the read does not hold: ${unread.join(', ') || 'none'}`);
    for (const member of WHOLE[type]) {
      expect(direct[member], `Given: the emulator reports ${member} of ${name}`).toBeDefined();
      expect(comparable(alarm.data[member], member), `${name}: ${member}, whole`).toEqual(comparable(direct[member], member));
    }
    expect(isEditableAlarm(alarm), `isEditableAlarm of ${name} (CW1)`).toBe(type === 'metric');
  }
  for (const name of unusual) expect((await read(name)).data.AlarmName, `${JSON.stringify(name)}: the alarm of that name`).toBe(name);
  expect(await api.readAlarm(studio.endpoint, `${prefix}-not-held`, studio.signal), 'a name not held: none (CW5)').toBeUndefined();

  const arn = (await metricAlarmDirect(ctx, seeded.port, metric)).AlarmArn;
  const tags = (await pageApi.readAlarmTags(studio.endpoint, arn, studio.signal)).map(({ Key, Value }) => ({ Key, Value }));
  expect(tags.sort((x, y) => ((x.Key ?? '') < (y.Key ?? '') ? -1 : 1)), 'readAlarmTags: the two tags, the empty value kept').toEqual([
    { Key: 'a', Value: '1' },
    { Key: 'empty', Value: '' },
  ]);

  expect(alarmEditValues(metric, await read(metric)).missingData, 'alarmEditValues: the treatment it was made with (CW2)').toBe('notBreaching');
  expect(alarmEditValues(plain, await read(plain)).missingData, 'alarmEditValues of an alarm made with none (CW2)').toBe('missing');
});

test('studio.cloudwatch-request-alarm-history', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-history');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await alarmPageApi(studio);
  const name = await seeded.metricAlarm(`${prefix}-history`, { TreatMissingData: 'ignore' });
  const sent = sentBodies(ctx);
  await api.readAlarmHistory(studio.endpoint, name, undefined, studio.signal);
  const size = sentNumber(sent, 'DescribeAlarmHistory', 'MaxRecords');
  let state = await firstState(ctx, seeded.port, name);
  let set = 0;
  const setAnother = async () => {
    state = another(state);
    await seeded.setState(name, state);
    set += 1;
  };
  while (!(await historyGivesToken(ctx, seeded.port, name, size))) {
    if (set >= MOST_MADE) throw new EnvError(`a direct DescribeAlarmHistory of ${String(size)} gives no token after ${String(MOST_MADE)} states set`);
    await setAnother();
  }
  // Should the emulator give a token for a history that ends with the page, one more item is on the second page.
  await setAnother();

  const direct = await historyDirect(ctx, seeded.port, name);
  const pages = await everyPage((token) => api.readAlarmHistory(studio.endpoint, name, token, studio.signal));
  expect(pages[0]?.length, "no token: as many items as Studio's page size").toBe(size);
  expect(pages.length, 'and a token').toBeGreaterThan(1);
  const items = pages.flat();
  expect(items.length, 'the pages hold as many items as the emulator reports').toBe(direct.length);
  // Studio's word of each raw type the history holds: the check holds neither the types nor the words.
  const wordOf = new Map<string, string>();
  for (const item of items) {
    const same = sameItems(item, direct);
    expect(same.length, `an item of the direct answer at ${String(item.time?.toISOString())} with the summary ${String(item.summary)}`).toBeGreaterThan(0);
    const raws = [...new Set(same.map((given) => given.HistoryItemType ?? ''))];
    expect((item.type ?? '').trim(), 'the type of an item is a word (CW6)').not.toBe('');
    expect(raws, `the type ${String(item.type)} is not the raw value (CW6)`).not.toContain(item.type);
    if (raws.length !== 1) continue;
    const raw = raws[0]!;
    expect(wordOf.get(raw) ?? item.type, `every item of the raw type ${raw} has one word`).toBe(item.type);
    wordOf.set(raw, item.type ?? '');
  }
  expect(wordOf.size, 'Given: the history holds items of more than one type').toBeGreaterThan(1);
  expect(new Set(wordOf.values()).size, 'items of different raw types have different words (CW6)').toBe(wordOf.size);
  expect(new Set(items.map((item) => item.type)).size, "at most Studio's three words over the history (CW6)").toBeLessThanOrEqual(3);
});

test('studio.cloudwatch-request-try-an-alarm', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-try');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await tryApi(studio);
  const pageApi = await alarmPageApi(studio);
  const name = await seeded.metricAlarm(`${prefix}-try`, { TreatMissingData: 'ignore', ActionsEnabled: true });
  const log = await seeded.logAlarm(`${prefix}-log`, `${prefix}/group`);
  // The rule names the log alarm, whose state nothing in this check sets.
  const composite = await seeded.compositeAlarm(`${prefix}-composite`, `ALARM("${log}")`);
  const first = await firstState(ctx, seeded.port, name);
  const history = async () => (await everyPage((token) => pageApi.readAlarmHistory(studio.endpoint, name, token, studio.signal))).flat();

  // Studio's three, each after another state: the one the alarm is in goes last.
  const order = [...STUDIO_STATES.filter((state) => state !== first), ...STUDIO_STATES.filter((state) => state === first)];
  expect([...order].sort(), "Given: each of Studio's three states").toEqual([...STUDIO_STATES].sort());
  for (const state of order) {
    const before = await history();
    const directBefore = await historyDirect(ctx, seeded.port, name);
    const reason = `tried ${state}`;
    await api.setAlarmState(studio.endpoint, name, state, reason, studio.signal);
    const alarm = await metricAlarmDirect(ctx, seeded.port, name);
    expect({ state: alarm.StateValue, reason: alarm.StateReason }, `setAlarmState ${state}: the emulator reports the state and the reason`).toEqual({ state, reason });
    // The change of state is the item the direct history gained; Studio's word for it is that of the item of
    // Studio's read that matches it, and the check holds neither the type nor the word.
    const directAfter = await historyDirect(ctx, seeded.port, name);
    const gained = directAfter.slice(0, directAfter.length - directBefore.length);
    expect(gained.length, `Given: the direct history gained one item by setting ${state}`).toBe(1);
    const after = await history();
    const word = after.find((item) => sameItems(item, gained).length > 0)?.type;
    expect((word ?? '').trim(), `setAlarmState ${state}: readAlarmHistory gives the item of the change, with a word for its type`).not.toBe('');
    expect(
      after.filter((item) => item.type === word).length,
      `setAlarmState ${state}: readAlarmHistory gives one more item of the type Studio words as a state change`,
    ).toBe(before.filter((item) => item.type === word).length + 1);
  }

  const sentState = another(await stateDirect(ctx, seeded.port, composite));
  await api.setAlarmState(studio.endpoint, composite, sentState, 'tried the composite', studio.signal);
  expect(await stateDirect(ctx, seeded.port, composite), 'setAlarmState of the composite alarm: the emulator reports the state sent').toBe(sentState);

  await api.setAlarmActions(studio.endpoint, name, false, studio.signal);
  expect((await metricAlarmDirect(ctx, seeded.port, name)).ActionsEnabled, 'setAlarmActions false: the actions off (CW13)').toBe(false);
  await api.setAlarmActions(studio.endpoint, name, true, studio.signal);
  expect((await metricAlarmDirect(ctx, seeded.port, name)).ActionsEnabled, 'setAlarmActions true: the actions on (CW13)').toBe(true);
});

test('studio.cloudwatch-request-tags-and-delete', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-tags');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await tagsApi(studio);
  const pageApi = await alarmPageApi(studio);
  const { deleteAlarm } = await deleteApi(studio);
  const { tagRows, tagChanges, changesOwed } = await tagsOf(studio);
  const tagged = await seeded.metricAlarm(`${prefix}-tagged`, {
    Tags: [
      { Key: 'a', Value: '1' },
      { Key: 'b', Value: '2' },
    ],
  });
  const second = await seeded.metricAlarm(`${prefix}-second`);
  const arn = (await metricAlarmDirect(ctx, seeded.port, tagged)).AlarmArn;
  const rows = async () => tagRows(await pageApi.readAlarmTags(studio.endpoint, arn, studio.signal));

  // As the Manage tags dialog saves: the draft against the tags it opened with, less what the latest read holds.
  const opened = await rows();
  expect([...opened].sort((x, y) => (x.key < y.key ? -1 : 1)), 'Given: the tags a and b').toEqual([
    { key: 'a', value: '1' },
    { key: 'b', value: '2' },
  ]);
  const draft = [
    { key: 'b', value: '3' },
    { key: 'c', value: '' },
  ];
  await api.saveAlarmTags(studio.endpoint, arn, changesOwed(tagChanges(opened, draft), await rows()), studio.signal);
  expect(await tagsDirect(ctx, seeded.port, arn), 'a removed, b changed, c added empty: the emulator reports exactly these').toEqual([
    { Key: 'b', Value: '3' },
    { Key: 'c', Value: '' },
  ]);

  const openedBefore = await rows();
  await cwOk(ctx, seeded.port, 'TagResource', { ResourceARN: arn, Tags: [{ Key: 'x', Value: 'outside' }] });
  const withN = [...openedBefore, { key: 'n', value: 'new' }];
  await api.saveAlarmTags(studio.endpoint, arn, changesOwed(tagChanges(openedBefore, withN), await rows()), studio.signal);
  expect(await tagsDirect(ctx, seeded.port, arn), 'a tag added outside is kept beside the others (CW12)').toEqual([
    { Key: 'b', Value: '3' },
    { Key: 'c', Value: '' },
    { Key: 'n', Value: 'new' },
    { Key: 'x', Value: 'outside' },
  ]);

  await deleteAlarm(studio.endpoint, second, studio.signal);
  expect(namesOf(await alarmDirect(ctx, seeded.port, second)), 'deleteAlarm: the emulator holds no alarm of that name').toEqual([]);
  expect(namesOf(await alarmDirect(ctx, seeded.port, tagged)), 'and still holds the first').toEqual([tagged]);
});
