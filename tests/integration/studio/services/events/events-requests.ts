// What EventBridge's request checks share (issue 741, design "Where the checks go"): the loaders of Studio's own
// modules of the service, and the direct calls the `events-*.requests.spec.ts` files arrange their Given with and
// compare with. The direct calls and `EventsSeeded` are those the browser checks had in `events.ts`, moved here as
// they were; `events.ts` gives them on to the browser checks. Nothing here takes a `page`, and nothing is imported
// from the support of the browser checks.
//
// - Direct calls: EventBridge's own sender here, over `directJson` of `support/aws-clients-general.ts`, and that
//   file's `directSqs`, `directSns` and `directLogs` for what a rule points at (straight to the emulator,
//   SigV4-signed with the key it wrote for this run, TLS verified against its `ca.pem`).
//   A refusal is read from its JSON `__type` and `message`; "the emulator's reason" a line asks for is the `message`
//   of a direct call that is refused the same way.
// - `EventsSeeded`: what a check makes, every name under the check's prefix `<p>`. When the check ends it removes
//   every event bus of the emulator whose name starts with `<p>` with its rules and their targets, every rule of
//   `default` whose name starts with `<p>`, and the queues, topics, log groups and IAM roles the check made, those
//   Studio's code made included. Issue 670 adds the roles (`directIam`) and a rule's role, state and tags.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import {
  createdTopicArn,
  directIam,
  directJson,
  directLogs,
  directSns,
  directSqs,
  type DirectAnswer,
} from '../../support/aws-clients-general';
import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';

const SOURCE = 'providers/aws/area/services/events';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface Page<T> {
  items: T[];
  next?: string;
}

/** An event bus as Studio's code reads it from the SDK: the times are dates. */
export interface StudioBus {
  Name?: string;
  Arn?: string;
  Description?: string;
  CreationTime?: Date;
  LastModifiedTime?: Date;
}

/** A rule as Studio's code reads it. */
export interface StudioRule {
  Name?: string;
  Arn?: string;
  State?: string;
  Description?: string;
  EventPattern?: string;
  ScheduleExpression?: string;
  EventBusName?: string;
  RoleArn?: string;
}

export type Read<K extends string, T> = ({ kind: 'found' } & Record<K, T>) | { kind: 'not-found'; message?: string };

export interface BusApi {
  listEventBuses(endpoint: string, prefix: string, token: string | undefined, signal: AbortSignal): Promise<Page<StudioBus>>;
  getEventBus(endpoint: string, name: string, signal: AbortSignal): Promise<Read<'bus', StudioBus>>;
  listResourceTags(endpoint: string, arn: string, signal: AbortSignal): Promise<Record<string, string>>;
}

export interface BusChangeApi {
  createEventBus(endpoint: string, input: object, signal: AbortSignal): Promise<void>;
  deleteEventBus(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
}

export interface TagChanges {
  remove: string[];
  put: Record<string, string>;
}

export interface BusSettingsApi {
  updateBusDescription(endpoint: string, name: string, description: string, signal: AbortSignal): Promise<void>;
  saveBusTags(endpoint: string, arn: string, changes: TagChanges, signal: AbortSignal): Promise<void>;
}

export interface BusForm {
  createBusInput(form: { name: string; description: string; tags: { key: string; value: string }[] }): object;
}

export interface Tags {
  tagChanges(before: Record<string, string>, after: Record<string, string>): TagChanges;
}

export interface RuleApi {
  listRules(
    endpoint: string,
    bus: string,
    prefix: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<Page<StudioRule>>;
  getRule(endpoint: string, bus: string, name: string, signal: AbortSignal): Promise<Read<'rule', StudioRule>>;
  listRuleTargets(endpoint: string, bus: string, rule: string, signal: AbortSignal): Promise<DirectTarget[]>;
}

export interface RuleCreateApi {
  ruleNameTaken(endpoint: string, bus: string, name: string, signal: AbortSignal): Promise<boolean>;
  createRule(endpoint: string, input: object, signal: AbortSignal): Promise<void>;
}

export interface RuleChangeApi {
  setRuleEnabled(endpoint: string, bus: string, name: string, enabled: boolean, signal: AbortSignal): Promise<void>;
  removeRuleTarget(endpoint: string, bus: string, name: string, id: string, signal: AbortSignal): Promise<void>;
  deleteRule(endpoint: string, bus: string, name: string, signal: AbortSignal): Promise<void>;
}

/** A role as a form holds it (`area/components/role-choices.ts`). */
export interface RoleChoice {
  name: string;
  arn: string;
}

export interface RuleFormValues {
  name: string;
  description: string;
  trigger: 'pattern' | 'schedule' | 'both';
  pattern: string;
  scheduleKind: 'rate' | 'cron';
  rate: string;
  unit: 'minute' | 'hour' | 'day';
  cron: string;
  state: 'ENABLED' | 'DISABLED';
  role: RoleChoice | undefined;
  tags: { key: string; value: string }[];
}

/** A failure as Studio's request functions give it (`lib/aws/request.ts`). */
export interface RequestFailure {
  kind: string;
  operation?: string;
  code?: string;
  message?: string;
}

/** A refusal thrown by Studio's request functions: a `RequestError`, carrying its failure. */
export interface Refused {
  failure: RequestFailure;
}

export interface RuleForm {
  INITIAL_RULE_FORM: RuleFormValues;
  rateExpression(value: string, unit: RuleFormValues['unit']): string;
  createRuleInput(form: RuleFormValues, bus: string): object;
  ruleEditForm(rule: StudioRule): RuleFormValues;
  editRuleInput(form: RuleFormValues, bus: string, name: string, read: StudioRule): { ScheduleExpression?: string };
  ruleRefusalField(failure: RequestFailure, input: object): 'pattern' | 'schedule' | undefined;
}

export type RuleSave = { kind: 'saved' } | { kind: 'gone'; message?: string };

export interface RuleEditApi {
  saveRule(endpoint: string, bus: string, name: string, form: RuleFormValues, signal: AbortSignal): Promise<RuleSave>;
}

export type PatternTest =
  | { kind: 'matches' }
  | { kind: 'does-not-match' }
  | { kind: 'refused'; field: 'pattern' | 'event'; failure: RequestFailure };

export interface PatternTestApi {
  testEventPattern(endpoint: string, pattern: string, event: string, signal: AbortSignal): Promise<PatternTest>;
}

export interface PatternTestText {
  sampleEvent(pattern: string, ruleArn: string | undefined, now: Date, id: string): string;
  checkTesterTexts(pattern: string, event: string): { pattern?: string; event?: string };
}

/** A standard queue as the dead-letter choice offers it. */
export interface QueueChoice {
  arn: string;
  name: string;
}

export interface QueueTopicChoices {
  standardQueueChoices(endpoint: string | undefined): {
    read(endpoint: string, text: string, token: string | undefined, signal: AbortSignal): Promise<Page<QueueChoice>>;
    optionOf(queue: QueueChoice): { value: string; label: string; description?: string };
  };
}

export interface Format {
  ruleStateText(state: string | undefined): string;
}

export interface TargetResource {
  value: string;
  label: string;
  description: string;
}

export type TargetKind = 'sqs' | 'sns' | 'logs';

/** A row of a transformed target's input paths, as the form holds it. */
export interface InputPathRow {
  key: number;
  name: string;
  path: string;
  start?: { name: string; path: string };
}

export interface TargetDraft {
  id: string;
  kind?: TargetKind;
  resource?: TargetResource;
  queueArn?: { url: string; arn: string };
  messageGroupId: string;
  inputKind: 'matched' | 'constant' | 'path' | 'transformed';
  input: string;
  path: string;
  paths: InputPathRow[];
  template: string;
  deadLetter: { arn: string; label: string } | undefined;
  retryAttempts: string;
  eventAge: string;
  role: RoleChoice | undefined;
}

export interface TargetForm {
  emptyTarget(): TargetDraft;
  isFifoTarget(draft: TargetDraft): boolean;
  buildTarget(draft: TargetDraft): DirectTarget | undefined;
  targetDraftFrom(target: DirectTarget): TargetDraft;
  isFifoTargetArn(target: DirectTarget): boolean;
}

export interface TargetApi {
  putRuleTargets(endpoint: string, bus: string, name: string, targets: DirectTarget[], signal: AbortSignal): Promise<void>;
  saveTarget(
    endpoint: string,
    bus: string,
    rule: string,
    draft: TargetDraft,
    signal: AbortSignal,
  ): Promise<{ kind: 'saved' } | { kind: 'gone' }>;
}

type ListChoices = (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<Page<TargetResource>>;

export interface TargetSources {
  listTargetQueues: ListChoices;
  listTargetTopics: ListChoices;
  listTargetLogGroups: ListChoices;
  getTargetQueueArn(endpoint: string, url: string, signal: AbortSignal): Promise<string>;
  targetChoiceSource(
    kind: TargetKind,
    endpoint: string | undefined,
  ): { read(endpoint: string, typed: string, token: string | undefined, signal: AbortSignal): Promise<Page<TargetResource>> };
}

export type SendOutcome = { kind: 'accepted'; id: string } | { kind: 'refused'; code: string; message?: string };

export interface SendApi {
  putEvent(endpoint: string, entry: object, signal: AbortSignal): Promise<SendOutcome>;
}

export interface SendForm {
  sendEntry(bus: string, form: { source: string; detailType: string; detail: string }): object;
}

export const busApi = (studio: StudioCode) => studio.load<BusApi>(`${SOURCE}/bus-api.ts`);
export const busChangeApi = (studio: StudioCode) => studio.load<BusChangeApi>(`${SOURCE}/bus-change-api.ts`);
export const busSettingsApi = (studio: StudioCode) => studio.load<BusSettingsApi>(`${SOURCE}/bus-settings-api.ts`);
export const busForm = (studio: StudioCode) => studio.load<BusForm>(`${SOURCE}/bus-form.ts`);
export const tags = (studio: StudioCode) => studio.load<Tags>('providers/aws/area/components/tags.ts');
export const ruleApi = (studio: StudioCode) => studio.load<RuleApi>(`${SOURCE}/rule-api.ts`);
export const ruleCreateApi = (studio: StudioCode) => studio.load<RuleCreateApi>(`${SOURCE}/rule-create-api.ts`);
export const ruleChangeApi = (studio: StudioCode) => studio.load<RuleChangeApi>(`${SOURCE}/rule-change-api.ts`);
export const ruleForm = (studio: StudioCode) => studio.load<RuleForm>(`${SOURCE}/rule-form.ts`);
export const ruleEditApi = (studio: StudioCode) => studio.load<RuleEditApi>(`${SOURCE}/rule-edit-api.ts`);
export const patternTestApi = (studio: StudioCode) => studio.load<PatternTestApi>(`${SOURCE}/pattern-test-api.ts`);
export const patternTest = (studio: StudioCode) => studio.load<PatternTestText>(`${SOURCE}/pattern-test.ts`);
export const queueTopicChoices = (studio: StudioCode) =>
  studio.load<QueueTopicChoices>('providers/aws/area/components/queue-topic-choices.ts');
export const format = (studio: StudioCode) => studio.load<Format>(`${SOURCE}/format.ts`);
export const targetForm = (studio: StudioCode) => studio.load<TargetForm>(`${SOURCE}/target-form.ts`);
export const targetApi = (studio: StudioCode) => studio.load<TargetApi>(`${SOURCE}/target-api.ts`);
export const targetSources = (studio: StudioCode) => studio.load<TargetSources>(`${SOURCE}/target-sources.ts`);
export const sendApi = (studio: StudioCode) => studio.load<SendApi>(`${SOURCE}/send-api.ts`);
export const sendForm = (studio: StudioCode) => studio.load<SendForm>(`${SOURCE}/send-form.ts`);

/** The most pages a list is followed before the check gives up. */
const MOST_PAGES = 1000;

/** Every page of a pager of Studio's, in order. */
export async function everyPage<T>(read: (token: string | undefined) => Promise<Page<T>>): Promise<T[][]> {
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

/** A time of a direct JSON answer (seconds since the epoch) as the milliseconds the SDK reads it to. */
export function millis(seconds: number | undefined): number | undefined {
  return seconds === undefined ? undefined : Math.round(seconds * 1000);
}

// ---------------------------------------------------------------------------------------------------------------
// Direct calls.
// ---------------------------------------------------------------------------------------------------------------

/** A direct answer, parsed: its status, its JSON body (`{}` when empty), and for a refusal its type and message. */
export interface Answer {
  status: number;
  json: Record<string, unknown>;
  type: string | null;
  message: string | null;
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
  const text = json.message ?? json.Message;
  return { status: answer.status, json, type, message: typeof text === 'string' ? text : null };
}

/** An EventBridge action (AWS JSON 1.1) with its JSON input, straight to the emulator. */
function directEvents(ctx: Ctx, port: number, action: string, input: object): Promise<DirectAnswer> {
  return directJson(ctx, port, 'events', '1.1', `AWSEvents.${action}`, input);
}

type Direct = (ctx: Ctx, port: number, action: string, input: object) => Promise<DirectAnswer>;

/** A sender of one service's JSON operations: sends, parses and logs the status. */
function sender(service: string, direct: Direct) {
  return async (ctx: Ctx, port: number, operation: string, input: object = {}): Promise<Answer> => {
    const answer = parsed(await direct(ctx, port, operation, input), `direct ${service} ${operation}`);
    ctx.log(`direct ${service} ${operation}: status ${String(answer.status)}${answer.type ? ` ${answer.type}` : ''}`);
    return answer;
  };
}

/** Fails the check unless `answer` is a 200. */
function ok(answer: Answer, what: string): Answer {
  if (answer.status !== 200) throw new Error(`direct ${what} answered ${String(answer.status)} ${JSON.stringify(answer.json)}`);
  return answer;
}

/** Sends the EventBridge `operation` with `input` straight to the emulator and logs its status. */
export const events = sender('events', directEvents);
const sqs = sender('sqs', directSqs);
const logs = sender('logs', directLogs);

/** Sends the EventBridge `operation` and fails the check unless the emulator answered 200. */
export async function eventsOk(ctx: Ctx, port: number, operation: string, input: object = {}): Promise<Answer> {
  return ok(await events(ctx, port, operation, input), operation);
}

/** A refusal of the emulator's: its code (the last part of `__type`) and its message. */
export interface Refusal {
  code: string;
  message: string;
}

/**
 * The emulator's reason for refusing the EventBridge `operation` with `input`, directly: the code and the `message`
 * of its refusal. Fails the check when the emulator does not refuse it with both.
 */
export async function refusalDirect(ctx: Ctx, port: number, operation: string, input: object): Promise<Refusal> {
  const answer = await events(ctx, port, operation, input);
  if (answer.status === 200 || !answer.type || !answer.message) {
    throw new Error(`direct ${operation} was not refused with a reason: ${String(answer.status)} ${JSON.stringify(answer.json)}`);
  }
  return { code: answer.type, message: answer.message };
}

/** An event bus as `ListEventBuses` and `DescribeEventBus` report it; the times are seconds since the epoch. */
export interface DirectBus {
  Name: string;
  Arn: string;
  Description?: string;
  CreationTime?: number;
  LastModifiedTime?: number;
  DeadLetterConfig?: { Arn?: string };
}

/** Every event bus whose name starts with `prefix`, directly, every page. */
export async function busesDirect(ctx: Ctx, port: number, prefix: string): Promise<DirectBus[]> {
  const buses: DirectBus[] = [];
  let token: string | undefined;
  do {
    const answer = await eventsOk(ctx, port, 'ListEventBuses', {
      NamePrefix: prefix,
      Limit: 100,
      ...(token === undefined ? {} : { NextToken: token }),
    });
    buses.push(...((answer.json.EventBuses ?? []) as DirectBus[]));
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return buses;
}

/** The event buses named exactly `name`, directly: none, or one. */
export async function busesNamedDirect(ctx: Ctx, port: number, name: string): Promise<DirectBus[]> {
  return (await busesDirect(ctx, port, name)).filter((bus) => bus.Name === name);
}

/** The event bus `name` as `DescribeEventBus` reports it; fails the check when the emulator holds none. */
export async function busDirect(ctx: Ctx, port: number, name: string): Promise<DirectBus> {
  return (await eventsOk(ctx, port, 'DescribeEventBus', { Name: name })).json as unknown as DirectBus;
}

/** The tags of the resource `arn`, directly. */
export async function tagsDirect(ctx: Ctx, port: number, arn: string): Promise<Record<string, string>> {
  const answer = await eventsOk(ctx, port, 'ListTagsForResource', { ResourceARN: arn });
  return Object.fromEntries(((answer.json.Tags ?? []) as { Key: string; Value: string }[]).map((t) => [t.Key, t.Value]));
}

/** A rule as `ListRules` and `DescribeRule` report it. */
export interface DirectRule {
  Name: string;
  Arn?: string;
  State?: string;
  Description?: string;
  EventPattern?: string;
  ScheduleExpression?: string;
  EventBusName?: string;
  RoleArn?: string;
}

/** Every rule of `bus` whose name starts with `prefix`, directly, every page. */
export async function rulesDirect(ctx: Ctx, port: number, bus: string, prefix = ''): Promise<DirectRule[]> {
  const rules: DirectRule[] = [];
  let token: string | undefined;
  do {
    const answer = await eventsOk(ctx, port, 'ListRules', {
      EventBusName: bus,
      Limit: 100,
      ...(prefix === '' ? {} : { NamePrefix: prefix }),
      ...(token === undefined ? {} : { NextToken: token }),
    });
    rules.push(...((answer.json.Rules ?? []) as DirectRule[]));
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return rules;
}

/** The rules of `bus` named exactly `name`, directly: none, or one. */
export async function rulesNamedDirect(ctx: Ctx, port: number, bus: string, name: string): Promise<DirectRule[]> {
  return (await rulesDirect(ctx, port, bus, name)).filter((rule) => rule.Name === name);
}

/** The rule `name` of `bus` as `DescribeRule` reports it; fails the check when the emulator holds none. */
export async function ruleDirect(ctx: Ctx, port: number, bus: string, name: string): Promise<DirectRule> {
  return (await eventsOk(ctx, port, 'DescribeRule', { Name: name, EventBusName: bus })).json as unknown as DirectRule;
}

/** A target as `ListTargetsByRule` reports it and `PutTargets` takes it. */
export interface DirectTarget {
  Id: string;
  Arn: string;
  Input?: string;
  InputPath?: string;
  InputTransformer?: { InputPathsMap?: Record<string, string>; InputTemplate: string };
  SqsParameters?: { MessageGroupId: string };
  DeadLetterConfig?: { Arn: string };
  RetryPolicy?: { MaximumRetryAttempts?: number; MaximumEventAgeInSeconds?: number };
  RoleArn?: string;
  /** A member the form does not offer, kept by an edit as the emulator listed it (issue 670, B8). */
  KinesisParameters?: { PartitionKeyPath: string };
}

/** The targets of the rule `rule` of `bus`, directly, by ID. */
export async function targetsDirect(ctx: Ctx, port: number, bus: string, rule: string): Promise<DirectTarget[]> {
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
  return targets.sort((a, b) => (a.Id < b.Id ? -1 : 1));
}

/** An IAM action (AWS Query) straight to the emulator: its status and XML body, its status logged. */
async function iam(ctx: Ctx, port: number, action: string, params: Record<string, string>): Promise<{ status: number; body: string }> {
  const answer = await directIam(ctx, port, action, params);
  if ('error' in answer) throw new EnvError(`direct iam ${action}: ${answer.error}`);
  ctx.log(`direct iam ${action}: status ${String(answer.status)}`);
  return answer;
}

/** The texts of every XML element `tag` of `xml`, in order, entities decoded. */
function elements(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((found) =>
    (found[1] ?? '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
  );
}

/**
 * The ARN of the role `name` as `ListRoles` gives it, directly, every page: the role ARN of the answer that ends with
 * the role's name. Fails the check when no page lists it.
 */
export async function roleArnListed(ctx: Ctx, port: number, name: string): Promise<string> {
  let marker: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const answer = await iam(ctx, port, 'ListRoles', { MaxItems: '100', ...(marker === undefined ? {} : { Marker: marker }) });
    if (answer.status !== 200) throw new Error(`direct ListRoles answered ${String(answer.status)} ${answer.body}`);
    const arn = elements(answer.body, 'Arn').find((each) => each.includes(':role/') && each.endsWith(`/${name}`));
    if (arn !== undefined) return arn;
    marker = elements(answer.body, 'IsTruncated')[0] === 'true' ? elements(answer.body, 'Marker')[0] : undefined;
    if (marker === undefined) break;
  }
  throw new Error(`ListRoles does not list the role ${name}`);
}

/** Whether the emulator still reports the topic `arn`, directly (`GetTopicAttributes` answers 200). */
export async function topicReported(ctx: Ctx, port: number, arn: string): Promise<boolean> {
  const answer = await directSns(ctx, port, 'GetTopicAttributes', { TopicArn: arn });
  if ('error' in answer) throw new EnvError(`direct sns GetTopicAttributes: ${answer.error}`);
  ctx.log(`direct sns GetTopicAttributes: status ${String(answer.status)}`);
  return answer.status === 200;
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

/** What a seeded event bus is made with. */
export interface BusSeed {
  description?: string;
  deadLetterArn?: string;
  tags?: Record<string, string>;
}

/** What a seeded rule is made with: a pattern, a schedule, or both. */
export interface RuleSeed {
  pattern?: string;
  schedule?: string;
  disabled?: boolean;
  /** The state as sent, when it is neither of `disabled`'s two (issue 670). */
  state?: string;
  description?: string;
  /** The role's ARN (issue 670). */
  role?: string;
  /** Tags given with `PutRule` (issue 670). */
  tags?: Record<string, string>;
}

/** A role a check made: its name and its ARN as `ListRoles` gives it. */
export interface SeededRole {
  name: string;
  arn: string;
}

/** The trust policy of a role EventBridge may assume. */
const EVENTS_TRUST = JSON.stringify({
  Version: '2012-10-17',
  Statement: [{ Effect: 'Allow', Principal: { Service: 'events.amazonaws.com' }, Action: 'sts:AssumeRole' }],
});

/** A queue the check made: its URL and its ARN as the emulator gives them. */
export interface SeededQueue {
  name: string;
  url: string;
  arn: string;
}

/** The policy that lets EventBridge send to a queue (test-criteria.md: a queue "that lets EventBridge in"). */
const LET_EVENTS_IN = JSON.stringify({
  Version: '2012-10-17',
  Statement: [
    { Effect: 'Allow', Principal: { Service: 'events.amazonaws.com' }, Action: 'sqs:SendMessage', Resource: '*' },
  ],
});

/** What a check makes under its prefix; all of it is removed when the check ends. */
export class EventsSeeded {
  private readonly queues: string[] = [];
  private readonly topics: string[] = [];
  private readonly groups: string[] = [];
  private readonly roles: string[] = [];

  constructor(
    private readonly ctx: Ctx,
    readonly port: number,
    readonly prefix: string,
  ) {
    ctx.own(this);
  }

  /** Whether the removal was already made: it is made once, by the check's own end or else by the teardown. */
  private removed = false;

  /**
   * The removal as the check's own last act (`finish`): what could not be removed fails the check. The shared
   * teardown only logs an error of `dispose`, so a check that ends by itself does not leave it to that.
   */
  async removeAll(): Promise<void> {
    this.removed = true;
    await this.remove();
  }

  /** The teardown's removal, for a check that stopped before its end; nothing is done after `removeAll`. */
  async dispose(): Promise<void> {
    if (this.removed) return;
    this.removed = true;
    await this.remove();
  }

  private under(name: string): void {
    if (!name.startsWith(this.prefix)) throw new Error(`${name} is not under the check's prefix ${this.prefix}`);
  }

  /** `CreateEventBus name` with `seed`'s description, dead-letter queue and tags; returns the bus as described. */
  async bus(name: string, seed: BusSeed = {}): Promise<DirectBus> {
    this.under(name);
    await eventsOk(this.ctx, this.port, 'CreateEventBus', {
      Name: name,
      ...(seed.description === undefined ? {} : { Description: seed.description }),
      ...(seed.deadLetterArn === undefined ? {} : { DeadLetterConfig: { Arn: seed.deadLetterArn } }),
      ...(seed.tags === undefined
        ? {}
        : { Tags: Object.entries(seed.tags).map(([Key, Value]) => ({ Key, Value })) }),
    });
    return busDirect(this.ctx, this.port, name);
  }

  /**
   * `PutRule name` on `bus` with `seed`; returns its name. A rule on `default` carries the check's prefix; a rule on
   * a bus of the check is removed with its bus.
   */
  async rule(bus: string, name: string, seed: RuleSeed): Promise<string> {
    if (bus === 'default') this.under(name);
    else this.under(bus);
    await eventsOk(this.ctx, this.port, 'PutRule', {
      Name: name,
      EventBusName: bus,
      State: seed.state ?? (seed.disabled === true ? 'DISABLED' : 'ENABLED'),
      ...(seed.pattern === undefined ? {} : { EventPattern: seed.pattern }),
      ...(seed.schedule === undefined ? {} : { ScheduleExpression: seed.schedule }),
      ...(seed.description === undefined ? {} : { Description: seed.description }),
      ...(seed.role === undefined ? {} : { RoleArn: seed.role }),
      ...(seed.tags === undefined
        ? {}
        : { Tags: Object.entries(seed.tags).map(([Key, Value]) => ({ Key, Value })) }),
    });
    return name;
  }

  /** `TagResource` of `tags` on the resource `arn`, directly (issue 670). */
  async tag(arn: string, tags: Record<string, string>): Promise<void> {
    await eventsOk(this.ctx, this.port, 'TagResource', {
      ResourceARN: arn,
      Tags: Object.entries(tags).map(([Key, Value]) => ({ Key, Value })),
    });
  }

  /** `CreateRole name`, a role EventBridge may assume, removed when the check ends; its ARN as `ListRoles` gives it. */
  async role(name: string): Promise<SeededRole> {
    this.under(name);
    const made = await iam(this.ctx, this.port, 'CreateRole', { RoleName: name, AssumeRolePolicyDocument: EVENTS_TRUST });
    if (made.status !== 200) throw new EnvError(`direct CreateRole ${name} answered ${String(made.status)} ${made.body}`);
    this.roles.push(name);
    return { name, arn: await roleArnListed(this.ctx, this.port, name) };
  }

  /** `PutTargets` of `targets` on the rule `rule` of `bus`; fails the check when the emulator refuses an entry. */
  async targets(bus: string, rule: string, targets: DirectTarget[]): Promise<void> {
    const answer = await eventsOk(this.ctx, this.port, 'PutTargets', { Rule: rule, EventBusName: bus, Targets: targets });
    if (answer.json.FailedEntryCount !== 0) {
      throw new Error(`the emulator did not store every seeded target: ${JSON.stringify(answer.json)}`);
    }
  }

  /** `CreateQueue name` (a FIFO queue when the name ends `.fifo`), with the policy that lets EventBridge in when asked. */
  async queue(name: string, seed: { letsEventsIn?: boolean } = {}): Promise<SeededQueue> {
    this.under(name);
    const attributes = {
      ...(name.endsWith('.fifo') ? { FifoQueue: 'true' } : {}),
      ...(seed.letsEventsIn === true ? { Policy: LET_EVENTS_IN } : {}),
    };
    const made = ok(
      await sqs(this.ctx, this.port, 'CreateQueue', {
        QueueName: name,
        ...(Object.keys(attributes).length === 0 ? {} : { Attributes: attributes }),
      }),
      'CreateQueue',
    );
    const url = made.json.QueueUrl as string;
    this.queues.push(url);
    const read = ok(
      await sqs(this.ctx, this.port, 'GetQueueAttributes', { QueueUrl: url, AttributeNames: ['QueueArn'] }),
      'GetQueueAttributes',
    );
    const arn = (read.json.Attributes as Record<string, string> | undefined)?.QueueArn;
    if (arn === undefined) throw new Error(`the emulator gave no ARN for the queue ${name}`);
    return { name, url, arn };
  }

  /** `CreateTopic name`; returns the topic's ARN. */
  async topic(name: string): Promise<string> {
    this.under(name);
    const answer = await directSns(this.ctx, this.port, 'CreateTopic', { Name: name });
    if ('error' in answer) throw new EnvError(`direct sns CreateTopic: ${answer.error}`);
    const arn = answer.status === 200 ? createdTopicArn(answer.body) : '';
    if (arn === '') throw new Error(`direct sns CreateTopic ${name} answered ${String(answer.status)} ${answer.body}`);
    this.topics.push(arn);
    return arn;
  }

  /**
   * `CreateLogGroup name`, the check's prefix somewhere in the name; returns the ARN the emulator reports as
   * `logGroupArn` (the form without `:*`).
   */
  async logGroup(name: string): Promise<string> {
    if (!name.includes(this.prefix)) throw new Error(`${name} does not hold the check's prefix ${this.prefix}`);
    ok(await logs(this.ctx, this.port, 'CreateLogGroup', { logGroupName: name }), 'CreateLogGroup');
    this.groups.push(name);
    const read = ok(await logs(this.ctx, this.port, 'DescribeLogGroups', { logGroupNamePrefix: name }), 'DescribeLogGroups');
    const group = ((read.json.logGroups ?? []) as { logGroupName: string; logGroupArn?: string }[]).find(
      (each) => each.logGroupName === name,
    );
    if (group?.logGroupArn === undefined) throw new Error(`the emulator gave no logGroupArn for ${name}`);
    return group.logGroupArn;
  }

  /** Removes the rule `name` of `bus` with its targets, directly; what the emulator refused is returned. */
  private async removeRule(bus: string, name: string): Promise<string | null> {
    try {
      const ids = (await targetsDirect(this.ctx, this.port, bus, name)).map((target) => target.Id);
      if (ids.length > 0) {
        const removed = await events(this.ctx, this.port, 'RemoveTargets', { Rule: name, EventBusName: bus, Ids: ids });
        if (removed.status !== 200) return `RemoveTargets answered ${String(removed.status)} ${JSON.stringify(removed.json)}`;
      }
      const deleted = await events(this.ctx, this.port, 'DeleteRule', { Name: name, EventBusName: bus });
      return deleted.status === 200 ? null : `DeleteRule answered ${String(deleted.status)} ${JSON.stringify(deleted.json)}`;
    } catch (e) {
      return (e as Error).message;
    }
  }

  /** Removes the event bus `name` with its rules and their targets, directly (a check that removes one outside). */
  async removeBus(name: string): Promise<void> {
    this.under(name);
    for (const rule of await rulesDirect(this.ctx, this.port, name)) {
      const refused = await this.removeRule(name, rule.Name);
      if (refused !== null) throw new Error(`the rule ${rule.Name} of ${name} could not be removed: ${refused}`);
    }
    await eventsOk(this.ctx, this.port, 'DeleteEventBus', { Name: name });
  }

  /**
   * Removes everything of the check: the rules of `default` under the prefix, every bus under the prefix with its
   * rules, then the queues, topics and log groups it made. One thing that could not be removed does not stop the
   * rest; what is still there at the end is an error that names it.
   */
  private async remove(): Promise<void> {
    const refused: string[] = [];
    const attempt = async (what: string, act: () => Promise<Answer | null>): Promise<void> => {
      try {
        const answer = await act();
        if (answer !== null && answer.status !== 200) {
          refused.push(`${what}: ${String(answer.status)} ${JSON.stringify(answer.json)}`);
        }
      } catch (e) {
        refused.push(`${what}: ${(e as Error).message}`);
      }
    };
    const removeRules = async (bus: string, prefix: string): Promise<void> => {
      let rules: DirectRule[] = [];
      await attempt(`ListRules ${bus}`, async () => {
        rules = await rulesDirect(this.ctx, this.port, bus, prefix);
        return null;
      });
      for (const rule of rules) {
        const said = await this.removeRule(bus, rule.Name);
        if (said !== null) refused.push(`rule ${rule.Name} of ${bus}: ${said}`);
      }
    };
    await removeRules('default', this.prefix);
    let buses: DirectBus[] = [];
    await attempt('ListEventBuses', async () => {
      buses = await busesDirect(this.ctx, this.port, this.prefix);
      return null;
    });
    for (const bus of buses) {
      await removeRules(bus.Name, '');
      await attempt(`DeleteEventBus ${bus.Name}`, () => events(this.ctx, this.port, 'DeleteEventBus', { Name: bus.Name }));
    }
    for (const url of this.queues) {
      await attempt(`DeleteQueue ${url}`, () => sqs(this.ctx, this.port, 'DeleteQueue', { QueueUrl: url }));
    }
    for (const arn of this.topics) {
      await attempt(`DeleteTopic ${arn}`, async () => {
        const answer = await directSns(this.ctx, this.port, 'DeleteTopic', { TopicArn: arn });
        return 'error' in answer
          ? { status: 0, json: { error: answer.error }, type: null, message: null }
          : { status: answer.status, json: { body: answer.body }, type: null, message: null };
      });
    }
    for (const name of this.groups) {
      await attempt(`DeleteLogGroup ${name}`, () => logs(this.ctx, this.port, 'DeleteLogGroup', { logGroupName: name }));
    }
    for (const name of this.roles) {
      await attempt(`DeleteRole ${name}`, async () => {
        const answer = await iam(this.ctx, this.port, 'DeleteRole', { RoleName: name });
        return { status: answer.status, json: { body: answer.body }, type: null, message: null };
      });
    }
    const left = [
      ...(await busesDirect(this.ctx, this.port, this.prefix)).map((bus) => `event bus ${bus.Name}`),
      ...(await rulesDirect(this.ctx, this.port, 'default', this.prefix)).map((rule) => `rule ${rule.Name} of default`),
    ];
    if (left.length > 0 || refused.length > 0) {
      throw new Error(
        `what the check made under ${this.prefix} could not all be removed: still there: ${left.join(', ') || 'nothing of EventBridge'}; refused: ${refused.join('; ') || 'nothing'}`,
      );
    }
  }
}
