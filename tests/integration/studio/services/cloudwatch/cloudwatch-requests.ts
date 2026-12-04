// What CloudWatch's request checks share (issue 741, design "Where the checks go"): the loaders of Studio's own
// modules of the service, and the direct calls the `cloudwatch-*.requests.spec.ts` files arrange their Given with and
// compare with. The direct calls and `CloudWatchSeeded` are those the browser checks had in `cloudwatch.ts`, moved
// here as they were; `cloudwatch.ts` gives them on to the browser checks. Nothing here takes a `page`, and nothing is
// imported from the support of the browser checks.
//
// - Direct calls: `directCloudWatch`, AWS JSON 1.0 through `directPost` of `support/aws-clients-general.ts` (straight
//   to the emulator, SigV4-signed with the key it wrote for this run, TLS verified against its `ca.pem`).
// - `CloudWatchSeeded`: the alarms and topics a check makes, every one named under the check's prefix, removed when
//   the check ends. A metric put with `PutMetricData` cannot be removed (issue 70): the one check that puts one puts
//   it in namespaces of its own prefix.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { createdTopicArn, directPost, directSns, type DirectAnswer } from '../../support/aws-clients-general';
import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';

const SOURCE = 'providers/aws/area/services/cloudwatch';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface TokenPage<T> {
  items: T[];
  next?: string;
}

/** An alarm as Studio's code holds it: its type and the SDK's read of it. */
export interface StudioAlarm {
  type: 'metric' | 'metric-math' | 'composite' | 'log';
  data: Record<string, unknown> & { AlarmName?: string; AlarmArn?: string; StateValue?: string };
}

export interface StudioHistoryItem {
  time: Date | undefined;
  type: string | undefined;
  summary: string | undefined;
}

export interface TagRow {
  key: string;
  value: string;
}

export interface TagChanges {
  remove: string[];
  put: TagRow[];
}

export interface Dimension {
  Name: string;
  Value: string;
}

/** The values of Studio's alarm form; `datapointsToAlarm` is undefined in an edit that leaves the count implicit. */
export interface FormValues {
  name: string;
  description: string;
  metric: { namespace: string; name: string; dimensions: Dimension[] | undefined };
  statistic: { kind: string; text?: string };
  period: number;
  comparison: string;
  threshold: string;
  evaluationPeriods: string;
  datapointsToAlarm: string | undefined;
  missingData: string;
  actionsEnabled: boolean;
  alarmActions: string[];
  okActions: string[];
  insufficientDataActions: string[];
}

export type EditResult =
  | { kind: 'saved' | 'gone' | 'not-editable' }
  | { kind: 'conflict'; fields: string[]; baseline: StudioAlarm; values: FormValues }
  | { kind: 'invalid'; errors: Record<string, string>; baseline: StudioAlarm; values: FormValues };

export interface AlarmsApi {
  listAlarms(
    endpoint: string,
    filters: { prefix?: string; state?: string },
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<TokenPage<StudioAlarm>>;
  readAlarm(endpoint: string, name: string, signal: AbortSignal): Promise<StudioAlarm | undefined>;
}

export interface AlarmPageApi {
  readAlarmHistory(endpoint: string, name: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<StudioHistoryItem>>;
  readAlarmTags(endpoint: string, arn: string, signal: AbortSignal): Promise<{ Key?: string; Value?: string }[]>;
}

export interface TryApi {
  setAlarmState(endpoint: string, name: string, state: string, reason: string, signal: AbortSignal): Promise<void>;
  setAlarmActions(endpoint: string, name: string, enabled: boolean, signal: AbortSignal): Promise<void>;
}

export interface DeleteApi {
  deleteAlarm(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
}

export interface TagsApi {
  saveAlarmTags(endpoint: string, arn: string, changes: TagChanges, signal: AbortSignal): Promise<void>;
}

export interface Tags {
  tagRows(tags: readonly { Key?: string; Value?: string }[]): TagRow[];
  tagChanges(opened: readonly TagRow[], draft: readonly TagRow[]): TagChanges;
  changesOwed(changes: TagChanges, latest: readonly TagRow[]): TagChanges;
}

export interface CreateApi {
  createAlarm(endpoint: string, input: Record<string, unknown>, signal: AbortSignal): Promise<'created' | 'exists'>;
}

export interface EditApi {
  editAlarm(endpoint: string, name: string, baseline: StudioAlarm, values: FormValues, signal: AbortSignal): Promise<EditResult>;
}

export interface AlarmEdit {
  alarmEditValues(name: string, alarm: StudioAlarm): FormValues;
  restoreImplicitDatapointCount(alarm: StudioAlarm, previous: FormValues, entries: FormValues): FormValues;
}

export interface AlarmForm {
  newAlarmForm(): FormValues;
  alarmFormInput(values: FormValues): Record<string, unknown>;
}

export interface AlarmModule {
  isEditableAlarm(alarm: StudioAlarm): boolean;
}

export interface MetricApi {
  listNamespaces(endpoint: string, signal: AbortSignal): Promise<{ name: string; metricCount: number }[]>;
  listMetricNames(endpoint: string, namespace: string, signal: AbortSignal): Promise<{ name: string; dimensionSetCount: number }[]>;
  listDimensionSets(endpoint: string, namespace: string, name: string, signal: AbortSignal): Promise<Dimension[][]>;
}

export interface TopicApi {
  listTopics(endpoint: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<string>>;
  listTopicArns(endpoint: string, signal: AbortSignal): Promise<string[]>;
}

export interface Format {
  alarmStateText(state: string | undefined): string;
  comparisonText(comparison: string | undefined): string;
  statisticText(statistic: string | undefined, extendedStatistic?: string): string;
}

export const alarmsApi = (studio: StudioCode) => studio.load<AlarmsApi>(`${SOURCE}/alarms-api.ts`);
export const alarmPageApi = (studio: StudioCode) => studio.load<AlarmPageApi>(`${SOURCE}/alarm-page-api.ts`);
export const tryApi = (studio: StudioCode) => studio.load<TryApi>(`${SOURCE}/try-api.ts`);
export const deleteApi = (studio: StudioCode) => studio.load<DeleteApi>(`${SOURCE}/delete-api.ts`);
export const tagsApi = (studio: StudioCode) => studio.load<TagsApi>(`${SOURCE}/tags-api.ts`);
export const tagsOf = (studio: StudioCode) => studio.load<Tags>(`${SOURCE}/tags.ts`);
export const createApi = (studio: StudioCode) => studio.load<CreateApi>(`${SOURCE}/create-api.ts`);
export const editApi = (studio: StudioCode) => studio.load<EditApi>(`${SOURCE}/edit-api.ts`);
export const alarmEdit = (studio: StudioCode) => studio.load<AlarmEdit>(`${SOURCE}/alarm-edit.ts`);
export const alarmForm = (studio: StudioCode) => studio.load<AlarmForm>(`${SOURCE}/alarm-form.ts`);
export const alarmModule = (studio: StudioCode) => studio.load<AlarmModule>(`${SOURCE}/alarm.ts`);
export const metricApi = (studio: StudioCode) => studio.load<MetricApi>(`${SOURCE}/metric-api.ts`);
export const topicApi = (studio: StudioCode) => studio.load<TopicApi>(`${SOURCE}/topic-api.ts`);
export const cloudwatchFormat = (studio: StudioCode) => studio.load<Format>(`${SOURCE}/format.ts`);

/**
 * Studio's three alarm states, as its state filter and its Set state dialog send them (`pages/alarm-list-page.tsx`,
 * `components/set-state-dialog.tsx`; neither exports its list): values of the API's model, an input of a check.
 */
export const STUDIO_STATES = ['OK', 'ALARM', 'INSUFFICIENT_DATA'] as const;

/** The items of `direct` a history item of Studio's read matches: the same time and the same summary. */
export function sameItems(item: StudioHistoryItem, direct: readonly DirectHistoryItem[]): DirectHistoryItem[] {
  return direct.filter(
    (given) => given.Timestamp !== undefined && Math.round(given.Timestamp * 1000) === item.time?.getTime() && given.HistorySummary === item.summary,
  );
}

/** The most pages a list is followed before the check gives up. */
const MOST_PAGES = 1000;

/** Every page of a pager, in order: `read` gives the items of a page and the token of the next. */
export async function everyPage<T>(read: (token: string | undefined) => Promise<TokenPage<T>>): Promise<T[][]> {
  const pages: T[][] = [];
  const given = new Set<string>();
  let token: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const page = await read(token);
    pages.push(page.items);
    token = page.next;
    if (token === undefined) return pages;
    // A token given twice is the function's fault, not the environment's: the check fails.
    if (given.has(token)) throw new Error(`a list gave the token of page ${String(n + 2)} a second time`);
    given.add(token);
  }
  throw new EnvError(`a list did not end in ${String(MOST_PAGES)} pages`);
}

/**
 * A value of an answer as two reads of it compare: a `Date` of the SDK's read, and a number under a member whose
 * name ends in `Timestamp` or `Date` of a direct JSON answer (seconds since the epoch), are both milliseconds.
 */
export function comparable(value: unknown, member = ''): unknown {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' && /(Timestamp|Date)$/.test(member)) return Math.round(value * 1000);
  if (Array.isArray(value)) return value.map((entry) => comparable(entry));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, comparable(entry, key)]),
    );
  }
  return value;
}

/** Whether `DescribeAlarms`, asked directly with `prefix` and a page of `size`, gives a token. */
export async function alarmsGiveToken(ctx: Ctx, port: number, prefix: string, size: number): Promise<boolean> {
  const answer = await cwOk(ctx, port, 'DescribeAlarms', { AlarmTypes: ALARM_TYPES, AlarmNamePrefix: prefix, MaxRecords: size });
  return typeof answer.json.NextToken === 'string' && answer.json.NextToken !== '';
}

/** Whether `DescribeAlarmHistory` of `name`, asked directly with a page of `size`, gives a token. */
export async function historyGivesToken(ctx: Ctx, port: number, name: string, size: number): Promise<boolean> {
  const answer = await cwOk(ctx, port, 'DescribeAlarmHistory', { AlarmName: name, AlarmTypes: ALARM_TYPES, MaxRecords: size });
  return typeof answer.json.NextToken === 'string' && answer.json.NextToken !== '';
}

/** The bound of the wait for an alarm's first state. */
const FIRST_STATE_BOUND_MS = 15_000;

/**
 * The state the metric alarm `name` reports, asked directly, once it reports one of Studio's three: the first state
 * of its evaluation. Fails the check when it reports none within the bound.
 */
export async function firstState(ctx: Ctx, port: number, name: string): Promise<string> {
  const known = (value: string | undefined) => STUDIO_STATES.some((state) => state === value);
  const last = await eventually(FIRST_STATE_BOUND_MS, async () => (await alarmDirect(ctx, port, name)).metric[0]?.StateValue, known);
  if (last === undefined || !known(last)) throw new Error(`the emulator reports ${name} in ${String(last)}, none of Studio's three states`);
  return last;
}

/** The one alarm named `name`, directly, of whatever type; fails the check when the emulator holds none or several. */
export async function oneAlarmDirect(ctx: Ctx, port: number, name: string): Promise<DirectAlarm> {
  const alarms = await alarmDirect(ctx, port, name);
  const all = [...alarms.metric, ...alarms.composite, ...alarms.log];
  if (all.length !== 1 || all[0] === undefined) throw new Error(`the emulator holds no single alarm named ${name}: ${JSON.stringify(alarms)}`);
  return all[0];
}

/** The ARNs of every topic `ListTopics`, asked directly page after page, gives. */
export async function topicArnsDirect(ctx: Ctx, port: number): Promise<string[]> {
  const arns: string[] = [];
  let token: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const answer = await directSns(ctx, port, 'ListTopics', token === undefined ? {} : { NextToken: token });
    if ('error' in answer) throw new EnvError(`direct ListTopics: ${answer.error}`);
    if (answer.status !== 200) throw new EnvError(`direct ListTopics answered ${String(answer.status)}`);
    arns.push(...[...answer.body.matchAll(/<TopicArn>([^<]*)<\/TopicArn>/g)].map((match) => match[1] ?? ''));
    token = /<NextToken>([^<]*)<\/NextToken>/.exec(answer.body)?.[1];
    if (token === undefined || token === '') return arns;
  }
  throw new EnvError('ListTopics did not end');
}

/** The query of a seeded log alarm. */
export const LOG_QUERY = 'fields @message';

// ---------------------------------------------------------------------------------------------------------------
// Direct calls.
// ---------------------------------------------------------------------------------------------------------------

/**
 * A CloudWatch action (AWS JSON 1.0) with its JSON input, straight to the emulator. It carries
 * `x-amzn-query-mode: true`, as AWS's SDK does for this service, so a refusal comes with the header
 * `x-amzn-query-error` that holds the code the SDK reports.
 */
function directCloudWatch(ctx: Ctx, port: number, action: string, input: object): Promise<DirectAnswer> {
  return directPost(ctx, port, 'monitoring', JSON.stringify(input), {
    'content-type': 'application/x-amz-json-1.0',
    'x-amz-target': `GraniteServiceVersion20100801.${action}`,
    'x-amzn-query-mode': 'true',
  });
}

/**
 * A direct answer, parsed: its status, its JSON body (`{}` when empty), and for a refusal its type, its message and
 * its code: the first part of the header `x-amzn-query-error` ("ValidationError;Sender") when the emulator sent it,
 * else the type.
 */
export interface Answer {
  status: number;
  json: Record<string, unknown>;
  type: string | null;
  message: string | null;
  code: string | null;
}

function parsed(answer: DirectAnswer, what: string): Answer {
  if ('error' in answer) throw new EnvError(`${what}: ${answer.error}`);
  let json: Record<string, unknown> = {};
  if (answer.body.trim() !== '') {
    try {
      json = JSON.parse(answer.body) as Record<string, unknown>;
    } catch {
      json = { raw: answer.body };
    }
  }
  const type = typeof json.__type === 'string' ? (json.__type.split('#').at(-1) ?? null) : null;
  const message = typeof json.message === 'string' ? json.message : null;
  const queryError = answer.headers?.['x-amzn-query-error'];
  const queryCode = (Array.isArray(queryError) ? queryError[0] : queryError)?.split(';')[0]?.trim();
  return { status: answer.status, json, type, message, code: queryCode ? queryCode : type };
}

/** Sends `operation` with `input` straight to the emulator and logs its status. */
export async function cw(ctx: Ctx, port: number, operation: string, input: object = {}): Promise<Answer> {
  const answer = parsed(await directCloudWatch(ctx, port, operation, input), `direct ${operation}`);
  ctx.log(`direct ${operation}: status ${String(answer.status)}${answer.type ? ` ${answer.type}` : ''}`);
  return answer;
}

/** Sends `operation` and fails the check unless the emulator answered 200. */
export async function cwOk(ctx: Ctx, port: number, operation: string, input: object = {}): Promise<Answer> {
  const answer = await cw(ctx, port, operation, input);
  if (answer.status !== 200) {
    throw new Error(`direct ${operation} answered ${String(answer.status)} ${JSON.stringify(answer.json)}`);
  }
  return answer;
}

const ALARM_TYPES = ['CompositeAlarm', 'MetricAlarm', 'LogAlarm'];

/** An alarm as `DescribeAlarms` reports it; the members a check reads are named, the others kept as they came. */
export interface DirectAlarm {
  AlarmName: string;
  AlarmArn: string;
  AlarmDescription?: string;
  ActionsEnabled?: boolean;
  AlarmActions?: string[];
  OKActions?: string[];
  InsufficientDataActions?: string[];
  StateValue?: string;
  StateReason?: string;
  Namespace?: string;
  MetricName?: string;
  Dimensions?: { Name: string; Value: string }[];
  Statistic?: string;
  ExtendedStatistic?: string;
  Period?: number;
  Unit?: string;
  EvaluationPeriods?: number;
  DatapointsToAlarm?: number;
  Threshold?: number;
  ComparisonOperator?: string;
  TreatMissingData?: string;
  AlarmRule?: string;
  [member: string]: unknown;
}

/** The alarms of a direct `DescribeAlarms`, by the list they came in. */
export interface DirectAlarms {
  metric: DirectAlarm[];
  composite: DirectAlarm[];
  log: DirectAlarm[];
}

/** Every alarm of a `DescribeAlarms` with `input`, of the three types, every page. */
async function describeAlarms(ctx: Ctx, port: number, input: object): Promise<DirectAlarms> {
  const alarms: DirectAlarms = { metric: [], composite: [], log: [] };
  let token: string | undefined;
  do {
    const answer = await cwOk(ctx, port, 'DescribeAlarms', {
      AlarmTypes: ALARM_TYPES,
      MaxRecords: 100,
      ...input,
      ...(token === undefined ? {} : { NextToken: token }),
    });
    alarms.metric.push(...((answer.json.MetricAlarms ?? []) as DirectAlarm[]));
    alarms.composite.push(...((answer.json.CompositeAlarms ?? []) as DirectAlarm[]));
    alarms.log.push(...((answer.json.LogAlarms ?? []) as DirectAlarm[]));
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return alarms;
}

/** Every alarm whose name starts with `prefix`, directly. */
export function alarmsDirect(ctx: Ctx, port: number, prefix: string): Promise<DirectAlarms> {
  return describeAlarms(ctx, port, { AlarmNamePrefix: prefix });
}

/** The alarms named exactly `name`, directly: none, or one in one of the three lists. */
export function alarmDirect(ctx: Ctx, port: number, name: string): Promise<DirectAlarms> {
  return describeAlarms(ctx, port, { AlarmNames: [name] });
}

/** The names of `alarms`, of every type, sorted. */
export function namesOf(alarms: DirectAlarms): string[] {
  return [...alarms.metric, ...alarms.composite, ...alarms.log].map((alarm) => alarm.AlarmName).sort();
}

/** The one metric alarm named `name`, directly; fails the check when the emulator holds none, or another type. */
export async function metricAlarmDirect(ctx: Ctx, port: number, name: string): Promise<DirectAlarm> {
  const alarms = await alarmDirect(ctx, port, name);
  const [alarm] = alarms.metric;
  if (alarm === undefined || alarms.metric.length !== 1 || alarms.composite.length + alarms.log.length !== 0) {
    throw new Error(`the emulator holds no single metric alarm named ${name}: ${JSON.stringify(alarms)}`);
  }
  return alarm;
}

/** The tags of the resource `arn`, directly, sorted by key. */
export async function tagsDirect(ctx: Ctx, port: number, arn: string): Promise<{ Key: string; Value: string }[]> {
  const answer = await cwOk(ctx, port, 'ListTagsForResource', { ResourceARN: arn });
  return ((answer.json.Tags ?? []) as { Key: string; Value: string }[])
    .map(({ Key, Value }) => ({ Key, Value }))
    .sort((x, y) => (x.Key < y.Key ? -1 : 1));
}

/** A history item as `DescribeAlarmHistory` reports it. */
export interface DirectHistoryItem {
  HistoryItemType?: string;
  HistorySummary?: string;
  Timestamp?: number;
}

/** The history of the alarm `name`, directly, every page, in the order the emulator gives (the newest first). */
export async function historyDirect(ctx: Ctx, port: number, name: string): Promise<DirectHistoryItem[]> {
  const items: DirectHistoryItem[] = [];
  let token: string | undefined;
  do {
    const answer = await cwOk(ctx, port, 'DescribeAlarmHistory', {
      AlarmName: name,
      AlarmTypes: ALARM_TYPES,
      MaxRecords: 100,
      ...(token === undefined ? {} : { NextToken: token }),
    });
    items.push(...((answer.json.AlarmHistoryItems ?? []) as DirectHistoryItem[]));
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return items;
}

/** Waits until a condition read directly holds, within `boundMs`; returns its last value. */
export async function eventually<T>(boundMs: number, read: () => Promise<T>, holds: (v: T) => boolean): Promise<T> {
  let last = await read();
  const found = await waitFor(boundMs, async () => {
    last = await read();
    return holds(last) ? last : undefined;
  });
  return found ?? last;
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes.
// ---------------------------------------------------------------------------------------------------------------

/** The role a seeded log alarm's scheduled query names; the emulator stores it and reads nothing through it. */
const QUERY_ROLE = 'arn:aws:iam::000000000000:role/emuforge-it-scheduled-query';

/**
 * The alarms and topics a check makes under its prefix; every alarm of that prefix, and each topic made here, is
 * deleted when the check ends.
 */
export class CloudWatchSeeded {
  private readonly topics: string[] = [];

  constructor(
    private readonly ctx: Ctx,
    readonly port: number,
    readonly prefix: string,
  ) {
    ctx.own(this);
  }

  /** The namespace the seeded metric alarms watch unless told otherwise: `<p>/ns`. */
  get namespace(): string {
    return `${this.prefix}/ns`;
  }

  private under(name: string): void {
    if (!name.startsWith(this.prefix)) throw new Error(`${name} is not under the check's prefix ${this.prefix}`);
  }

  /**
   * `PutMetricAlarm name`: the metric `Errors` of `<p>/ns`, Sum over 60 seconds, greater than 1, 1 period, with
   * `overrides` over those (a member given as `undefined` is left out); returns the name. Put again for a name that
   * exists, it replaces the alarm, as the operation does.
   */
  async metricAlarm(name: string, overrides: Record<string, unknown> = {}): Promise<string> {
    this.under(name);
    await cwOk(this.ctx, this.port, 'PutMetricAlarm', {
      AlarmName: name,
      Namespace: this.namespace,
      MetricName: 'Errors',
      Statistic: 'Sum',
      Period: 60,
      EvaluationPeriods: 1,
      Threshold: 1,
      ComparisonOperator: 'GreaterThanThreshold',
      ...overrides,
    });
    return name;
  }

  /** `PutMetricAlarm name` on a metric math expression: two entries of `Metrics`, `m1` a metric and `e1` `m1*2`. */
  async mathAlarm(name: string): Promise<string> {
    this.under(name);
    await cwOk(this.ctx, this.port, 'PutMetricAlarm', {
      AlarmName: name,
      Metrics: [
        {
          Id: 'm1',
          MetricStat: { Metric: { Namespace: this.namespace, MetricName: 'Errors' }, Period: 60, Stat: 'Sum' },
          ReturnData: false,
        },
        { Id: 'e1', Expression: 'm1*2', ReturnData: true },
      ],
      EvaluationPeriods: 1,
      Threshold: 1,
      ComparisonOperator: 'GreaterThanThreshold',
    });
    return name;
  }

  /** `PutCompositeAlarm name` with the rule `rule`; returns the name. */
  async compositeAlarm(name: string, rule: string): Promise<string> {
    this.under(name);
    await cwOk(this.ctx, this.port, 'PutCompositeAlarm', { AlarmName: name, AlarmRule: rule });
    return name;
  }

  /** `PutLogAlarm name`: the query `fields @message` on the log group `group`, every 5 minutes; returns the name. */
  async logAlarm(name: string, group: string): Promise<string> {
    this.under(name);
    await cwOk(this.ctx, this.port, 'PutLogAlarm', {
      AlarmName: name,
      ScheduledQueryConfiguration: {
        QueryString: LOG_QUERY,
        LogGroupIdentifiers: [group],
        ScheduledQueryRoleARN: QUERY_ROLE,
        ScheduleConfiguration: { ScheduleExpression: 'rate(5 minutes)', StartTimeOffset: 300 },
        AggregationExpression: 'count(*)',
      },
      QueryResultsToEvaluate: 1,
      QueryResultsToAlarm: 1,
      Threshold: 1,
      ComparisonOperator: 'GreaterThanThreshold',
    });
    return name;
  }

  /** SNS `CreateTopic name`; returns the topic's ARN. The topic is deleted when the check ends. */
  async topic(name: string): Promise<string> {
    this.under(name);
    const answer = await directSns(this.ctx, this.port, 'CreateTopic', { Name: name });
    if ('error' in answer) throw new EnvError(`direct CreateTopic: ${answer.error}`);
    const arn = createdTopicArn(answer.body);
    if (answer.status !== 200 || arn === '') {
      throw new Error(`direct CreateTopic answered ${String(answer.status)} ${answer.body}`);
    }
    this.topics.push(arn);
    return arn;
  }

  /** `SetAlarmState name` to `state` with `reason`, as an app or the AWS CLI would. */
  async setState(name: string, state: string, reason = 'set outside'): Promise<void> {
    await cwOk(this.ctx, this.port, 'SetAlarmState', { AlarmName: name, StateValue: state, StateReason: reason });
  }

  /** `DeleteAlarms name`, as an app or the AWS CLI would while a screen shows the alarm. */
  async deleteAlarm(name: string): Promise<void> {
    await cwOk(this.ctx, this.port, 'DeleteAlarms', { AlarmNames: [name] });
  }

  /** `PutMetricData`: one data point, now, for `metric` of `namespace` with `dimensions`. */
  async metricData(namespace: string, metric: string, dimensions: { Name: string; Value: string }[]): Promise<void> {
    await cwOk(this.ctx, this.port, 'PutMetricData', {
      Namespace: namespace,
      MetricData: [{ MetricName: metric, Dimensions: dimensions, Value: 1, Timestamp: Math.floor(Date.now() / 1000) }],
    });
  }

  /**
   * Deletes every alarm of the emulator under the check's prefix, one name a call and the composite alarms first (a
   * composite alarm that names another keeps that one from being deleted), then the topics made here, then reads the
   * prefix again. No step keeps the next from being tried: a read of the prefix that fails, a refusal and a call that
   * did not get through are each noted, and the topics are deleted whatever became of the alarms. Whatever was
   * noted, and each alarm still there at the end with what the emulator answered for it, is one error.
   */
  async clean(): Promise<void> {
    const problems: string[] = [];
    const refused = new Map<string, string>();
    const remove = async (name: string): Promise<void> => {
      try {
        const answer = await cw(this.ctx, this.port, 'DeleteAlarms', { AlarmNames: [name] });
        if (answer.status !== 200) {
          refused.set(name, `DeleteAlarms answered ${String(answer.status)} ${JSON.stringify(answer.json)}`);
        }
      } catch (e) {
        refused.set(name, `DeleteAlarms: ${(e as Error).message}`);
      }
    };
    try {
      const held = await alarmsDirect(this.ctx, this.port, this.prefix);
      for (const alarm of [...held.composite, ...held.log, ...held.metric]) await remove(alarm.AlarmName);
    } catch (e) {
      problems.push(`the alarms under ${this.prefix} could not be read for their removal: ${(e as Error).message}`);
    }

    for (const arn of [...this.topics]) {
      let problem: string | undefined;
      try {
        const answer = await directSns(this.ctx, this.port, 'DeleteTopic', { TopicArn: arn });
        if ('error' in answer) problem = answer.error;
        else if (answer.status !== 200) problem = `DeleteTopic answered ${String(answer.status)}`;
      } catch (e) {
        problem = (e as Error).message;
      }
      if (problem === undefined) this.topics.splice(this.topics.indexOf(arn), 1);
      else problems.push(`the topic ${arn} could not be removed: ${problem}`);
    }

    try {
      const left = namesOf(await alarmsDirect(this.ctx, this.port, this.prefix));
      if (left.length > 0) {
        problems.push(
          `the alarms under ${this.prefix} that could not be removed: ${left
            .map((name) => `${JSON.stringify(name)} (${refused.get(name) ?? 'deleted with 200 and still reported'})`)
            .join('; ')}`,
        );
      }
    } catch (e) {
      problems.push(`the alarms under ${this.prefix} could not be read after their removal: ${(e as Error).message}`);
    }
    if (problems.length > 0) throw new Error(problems.join('\n'));
  }

  /**
   * The cleanup of a check that did not reach its `finish` (a check that threw on its way): the same as `clean`. The
   * fixture only logs what this throws, which is why a check that runs to its end cleans up through `finish`.
   */
  async dispose(): Promise<void> {
    await this.clean();
  }
}
