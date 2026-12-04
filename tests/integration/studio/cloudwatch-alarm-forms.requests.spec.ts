// Request checks of CloudWatch's alarm forms (issue 741, test-criteria/cloudwatch.md, "Request scenarios of
// CloudWatch", the file of `create-api.ts`, `edit-api.ts`, `metric-api.ts` and `topic-api.ts`; readings CW1, CW3,
// CW4, CW5, CW10). Each check names what it makes with its own prefix and removes it when it ends
// (`CloudWatchSeeded`); the metrics `metric-choices` puts stay in the run's emulator, in namespaces of its prefix (a
// metric cannot be removed, issue 70). A value a line compares is read from the emulator in the run.
//
// Ids: `studio.cloudwatch-request-create-an-alarm`, `studio.cloudwatch-request-edit-an-alarm`,
// `studio.cloudwatch-request-metric-choices`, `studio.cloudwatch-request-topic-choices`.

import { expect, test } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import {
  alarmDirect,
  alarmEdit,
  alarmForm,
  alarmsApi,
  CloudWatchSeeded,
  createApi,
  cwOk,
  editApi,
  everyPage,
  metricAlarmDirect,
  metricApi,
  namesOf,
  tagsDirect,
  topicApi,
  topicArnsDirect,
  type DirectAlarm,
  type FormValues,
  type StudioAlarm,
} from './services/cloudwatch/cloudwatch-requests';

/** The members of a direct alarm that `PutMetricAlarm` takes, to put the alarm again with one of them changed. */
const PUT_MEMBERS = [
  'AlarmDescription',
  'ActionsEnabled',
  'AlarmActions',
  'OKActions',
  'InsufficientDataActions',
  'Namespace',
  'MetricName',
  'Dimensions',
  'Statistic',
  'ExtendedStatistic',
  'Period',
  'Unit',
  'EvaluationPeriods',
  'DatapointsToAlarm',
  'Threshold',
  'ComparisonOperator',
  'TreatMissingData',
] as const;

function putMembers(alarm: DirectAlarm): Record<string, unknown> {
  return Object.fromEntries(PUT_MEMBERS.map((member) => [member, alarm[member]]));
}

test('studio.cloudwatch-request-create-an-alarm', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-create');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const { createAlarm } = await createApi(studio);
  const { newAlarmForm, alarmFormInput } = await alarmForm(studio);
  const topic = await seeded.topic(`${prefix}-topic`);
  const held = await seeded.metricAlarm(`${prefix}-held`, { Threshold: 3 });
  const composite = await seeded.compositeAlarm(`${prefix}-composite`, `ALARM("${held}")`);
  /** As the create page calls it: `alarmFormInput` of the form and the name. */
  const create = (form: FormValues) => createAlarm(studio.endpoint, { ...alarmFormInput(form), AlarmName: form.name }, studio.signal);

  const whole: FormValues = {
    ...newAlarmForm(),
    name: `${prefix}-whole`,
    description: 'a whole form',
    metric: { namespace: `${prefix}/forms`, name: 'Latency', dimensions: [{ Name: 'Service', Value: 'api' }] },
    statistic: { kind: 'Maximum' },
    period: 60,
    comparison: 'GreaterThanOrEqualToThreshold',
    threshold: '5',
    evaluationPeriods: '3',
    datapointsToAlarm: '2',
    missingData: 'notBreaching',
    alarmActions: [topic],
  };
  expect(await create(whole), 'a whole form and a name not held').toBe('created');
  expect(await metricAlarmDirect(ctx, seeded.port, whole.name), 'the emulator reports the alarm with each value').toMatchObject({
    AlarmDescription: 'a whole form',
    Namespace: `${prefix}/forms`,
    MetricName: 'Latency',
    Dimensions: [{ Name: 'Service', Value: 'api' }],
    Statistic: 'Maximum',
    Period: 60,
    ComparisonOperator: 'GreaterThanOrEqualToThreshold',
    Threshold: 5,
    EvaluationPeriods: 3,
    DatapointsToAlarm: 2,
    TreatMissingData: 'notBreaching',
    AlarmActions: [topic],
  });

  const least: FormValues = {
    ...newAlarmForm(),
    name: `${prefix}-least`,
    metric: { namespace: `${prefix}/forms`, name: 'Errors', dimensions: [] },
    threshold: '1',
  };
  expect(await create(least), 'the least form').toBe('created');
  const leastHeld = await metricAlarmDirect(ctx, seeded.port, least.name);
  expect(leastHeld.AlarmDescription ?? '', 'the least form: no description').toBe('');
  expect(leastHeld.Dimensions ?? [], 'no dimension').toEqual([]);
  expect(leastHeld.AlarmActions ?? [], 'no action').toEqual([]);
  expect(
    { datapoints: leastHeld.DatapointsToAlarm, periods: leastHeld.EvaluationPeriods },
    "the count of data points is the form's evaluation periods, which the form sends",
  ).toEqual({ datapoints: Number(least.evaluationPeriods), periods: Number(least.evaluationPeriods) });

  expect(await create({ ...whole, name: held, threshold: '9' }), 'the name the metric alarm holds').toBe('exists');
  expect((await metricAlarmDirect(ctx, seeded.port, held)).Threshold, 'the emulator reports that alarm with the threshold it had (CW5)').toBe(3);

  expect(await create({ ...whole, name: composite }), 'the name the composite alarm holds').toBe('exists');
  const named = await alarmDirect(ctx, seeded.port, composite);
  expect(
    { composite: named.composite.map((alarm) => alarm.AlarmName), metric: named.metric.length },
    'the emulator still reports a composite alarm of that name and no metric alarm (CW5)',
  ).toEqual({ composite: [composite], metric: 0 });
});

test('studio.cloudwatch-request-edit-an-alarm', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-edit');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await alarmsApi(studio);
  const { editAlarm } = await editApi(studio);
  const { alarmEditValues, restoreImplicitDatapointCount } = await alarmEdit(studio);
  const action = `arn:aws:lambda:us-east-1:000000000000:function:${prefix}-fn`;
  const first = await seeded.metricAlarm(`${prefix}-first`, {
    EvaluationPeriods: 3,
    Unit: 'Seconds',
    AlarmDescription: 'before',
    AlarmActions: [action],
    Tags: [{ Key: 'team', Value: 'core' }],
  });
  const explicit = await seeded.metricAlarm(`${prefix}-explicit`, { EvaluationPeriods: 3, DatapointsToAlarm: 2 });
  const math = await seeded.mathAlarm(`${prefix}-math`);
  const read = async (name: string): Promise<StudioAlarm> => {
    const alarm = await api.readAlarm(studio.endpoint, name, studio.signal);
    if (alarm === undefined) throw new Error(`readAlarm gave no alarm for ${name}`);
    return alarm;
  };
  const made = await metricAlarmDirect(ctx, seeded.port, first);
  expect(made.DatapointsToAlarm, 'Given: no data points to alarm').toBeUndefined();

  // Another threshold; what the form does not offer, and what it left as it was, stays (CW3).
  const opened = await read(first);
  const opening = alarmEditValues(first, opened);
  expect((await editAlarm(studio.endpoint, first, opened, { ...opening, threshold: '7' }, studio.signal)).kind, 'another threshold').toBe('saved');
  const saved = await metricAlarmDirect(ctx, seeded.port, first);
  expect(saved.Threshold, 'the emulator reports that threshold').toBe(7);
  expect(
    {
      unit: saved.Unit,
      description: saved.AlarmDescription,
      actions: saved.AlarmActions,
      datapoints: saved.DatapointsToAlarm,
      missing: saved.TreatMissingData,
    },
    'and, as before, the unit, the description, the action, no data points to alarm and no treatment of missing data (CW3)',
  ).toEqual({
    unit: made.Unit,
    description: made.AlarmDescription,
    actions: made.AlarmActions,
    datapoints: undefined,
    missing: made.TreatMissingData,
  });
  expect(saved.Unit, 'Given: the unit the alarm was made with').toBe('Seconds');
  expect(saved.AlarmActions, 'Given: the action the alarm was made with').toEqual([action]);
  expect(await tagsDirect(ctx, seeded.port, saved.AlarmArn), 'and the tag').toEqual([{ Key: 'team', Value: 'core' }]);

  // Entries that come back to the opening numbers after others (CW3).
  const periods = opening.evaluationPeriods;
  const others: FormValues = { ...opening, datapointsToAlarm: '2' };
  const back: FormValues = { ...opening, datapointsToAlarm: periods };
  expect(restoreImplicitDatapointCount(opened, others, back).datapointsToAlarm, 'back to the opening numbers: no explicit count (CW3)').toBeUndefined();
  const explicitOpened = await read(explicit);
  const explicitBack: FormValues = { ...alarmEditValues(explicit, explicitOpened), datapointsToAlarm: '3' };
  expect(
    restoreImplicitDatapointCount(explicitOpened, { ...explicitBack, datapointsToAlarm: '1' }, explicitBack),
    'of the alarm with an explicit count: the entries as they are (CW3)',
  ).toEqual(explicitBack);

  // The actions turned off outside while the form is open (CW4).
  const beforeOff = await read(first);
  await cwOk(ctx, seeded.port, 'DisableAlarmActions', { AlarmNames: [first] });
  expect(
    (await editAlarm(studio.endpoint, first, beforeOff, { ...alarmEditValues(first, beforeOff), description: 'another' }, studio.signal)).kind,
    'another description after the actions were turned off',
  ).toBe('saved');
  const off = await metricAlarmDirect(ctx, seeded.port, first);
  expect({ description: off.AlarmDescription, actions: off.ActionsEnabled }, 'the emulator reports the description and the actions still off (CW4)').toEqual({
    description: 'another',
    actions: false,
  });

  // The threshold set outside while the form is open (CW4).
  const beforeOutside = await read(first);
  await seeded.metricAlarm(first, { ...putMembers(off), Threshold: 9 });
  const outside = (await metricAlarmDirect(ctx, seeded.port, first)).Threshold;
  expect(outside, 'Given: the threshold set directly').toBe(9);
  const third = { ...alarmEditValues(first, beforeOutside), threshold: '11' };
  const conflict = await editAlarm(studio.endpoint, first, beforeOutside, third, studio.signal);
  expect(conflict.kind, 'a third threshold after it was set outside: a conflict').toBe('conflict');
  if (conflict.kind === 'conflict') {
    expect(conflict.fields, 'that names the threshold').toEqual(['threshold']);
    expect(conflict.baseline.data.Threshold, 'with the value the emulator now reports').toBe(outside);
  }
  expect((await metricAlarmDirect(ctx, seeded.port, first)).Threshold, 'and the emulator reports it unchanged').toBe(outside);
  const again = await read(first);
  expect(
    (await editAlarm(studio.endpoint, first, again, { ...alarmEditValues(first, again), threshold: '11' }, studio.signal)).kind,
    'with the alarm read again as the baseline',
  ).toBe('saved');
  expect((await metricAlarmDirect(ctx, seeded.port, first)).Threshold, 'the emulator reports the third threshold').toBe(11);

  // The alarm deleted outside (CW4).
  const last = await read(first);
  await seeded.deleteAlarm(first);
  expect(
    (await editAlarm(studio.endpoint, first, last, { ...alarmEditValues(first, last), threshold: '13' }, studio.signal)).kind,
    'after the alarm was deleted',
  ).toBe('gone');
  expect(namesOf(await alarmDirect(ctx, seeded.port, first)), 'and the emulator holds no alarm of that name').toEqual([]);

  // An alarm that became a metric math alarm while its form was open (CW1): the baseline is the metric alarm read.
  const becomes = await seeded.metricAlarm(`${prefix}-becomes-math`);
  const metricRead = await read(becomes);
  await seeded.mathAlarm(becomes);
  const mathBefore = await alarmDirect(ctx, seeded.port, becomes);
  expect(mathBefore.metric[0]?.Metrics, 'Given: the emulator reports a metric math alarm of that name').toBeDefined();
  expect(
    (await editAlarm(studio.endpoint, becomes, metricRead, { ...alarmEditValues(becomes, metricRead), threshold: '21' }, studio.signal)).kind,
    'the metric math alarm',
  ).toBe('not-editable');
  expect(await alarmDirect(ctx, seeded.port, becomes), 'and the emulator reports it unchanged').toEqual(mathBefore);
  expect(namesOf(await alarmDirect(ctx, seeded.port, math)), 'Given: the metric math alarm made directly is held').toEqual([math]);
});

test('studio.cloudwatch-request-metric-choices', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-metrics');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await metricApi(studio);
  const one = `${prefix}/one`;
  const two = `${prefix}/two`;
  const dimensions = [{ Name: 'Service', Value: 'api' }];
  await seeded.metricData(one, 'Latency', dimensions);
  await seeded.metricData(two, 'Errors', []);

  const namespaces = (await api.listNamespaces(studio.endpoint, studio.signal)).map(({ name }) => name).filter((name) => name.startsWith(prefix));
  expect(namespaces.sort(), 'listNamespaces: both namespaces, each once').toEqual([one, two]);

  const names = (await api.listMetricNames(studio.endpoint, one, studio.signal)).map(({ name }) => name);
  expect(names, "listMetricNames of the first namespace: the first metric's name").toContain('Latency');
  expect(names, "and not the second's (CW10)").not.toContain('Errors');

  expect(await api.listDimensionSets(studio.endpoint, one, 'Latency', studio.signal), 'listDimensionSets: the one set it was put with (CW10)').toEqual([dimensions]);
  expect(await api.listDimensionSets(studio.endpoint, one, 'Errors', studio.signal), "with the second metric's name: none (CW10)").toEqual([]);
});

test('studio.cloudwatch-request-topic-choices', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'cw-rq-topics');
  const seeded = new CloudWatchSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await topicApi(studio);
  const topic = await seeded.topic(`${prefix}-topic`);
  const direct = await topicArnsDirect(ctx, seeded.port);
  expect(direct.filter((arn) => arn === topic).length, 'Given: the emulator reports the topic').toBe(1);

  const paged = (await everyPage((token) => api.listTopics(studio.endpoint, token, studio.signal))).flat();
  expect(paged, 'listTopics, every page: the ARN the emulator reports for the topic').toContain(topic);

  const arns = await api.listTopicArns(studio.endpoint, studio.signal);
  expect(arns, 'listTopicArns: the ARNs of every page').toEqual(paged);
  expect(arns.filter((arn) => arn === topic).length, "the topic's among them once").toBe(1);
});
