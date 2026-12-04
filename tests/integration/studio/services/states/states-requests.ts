// What Step Functions' request checks share (issue 741, design "Where the checks go"): the loaders of Studio's own
// modules of the service and of the area's role choices, and the direct calls the `states-*.requests.spec.ts` files
// arrange their Given with and compare with. The direct calls, the definitions and `StatesSeeded` are those the
// browser checks had in `states.ts`, moved here; `states.ts` gives them on to the browser checks. Nothing here takes
// a `page`, and nothing is imported from the support of the browser checks.
//
// - Direct calls: straight to the emulator, SigV4-signed with the key it wrote for this run, TLS verified against its
//   `ca.pem`. A read the emulator refuses throws; no code of the emulator's is written here. `RUNNING` is the API
//   model's value for an execution that has not ended: the condition of a wait and of the cleanup, asserted by no line.
// - `StatesSeeded`: what a check makes, every name under the check's prefix, removed when the check ends.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { directSfn } from '../../support/aws-clients';
import { directIam, directKms, directSqs, type DirectAnswer } from '../../support/aws-clients-general';
import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';

const SOURCE = 'providers/aws/area/services/states';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface TokenPage<T> {
  items: T[];
  next?: string;
}

export type Found<K extends string, T> = ({ kind: 'found' } & Record<K, T>) | { kind: 'not-found'; message?: string };

export interface MachineRow {
  arn: string;
  name?: string;
  type?: string;
  creationDate?: Date;
}

export interface MachinesApi {
  PAGE_SIZE: number;
  listStateMachines(endpoint: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<MachineRow>>;
  deleteStateMachine(endpoint: string, arn: string, signal: AbortSignal): Promise<void>;
}

export interface StudioMachine {
  arn: string;
  name?: string;
  status?: string;
  definition?: string;
  roleArn?: string;
  type?: string;
  creationDate?: Date;
  loggingLevel?: string;
  tracingEnabled?: boolean;
  encryption?: { type?: string; kmsKeyId?: string; reusePeriodSeconds?: number };
}

export interface ExecutionRow {
  arn: string;
  name?: string;
  status?: string;
  startDate?: Date;
  stopDate?: Date;
}

export interface TagChanges {
  remove: string[];
  put: Record<string, string>;
}

export interface MachineApi {
  EXECUTIONS_PAGE_SIZE: number;
  describeStateMachine(endpoint: string, arn: string, signal: AbortSignal): Promise<Found<'machine', StudioMachine>>;
  listExecutions(
    endpoint: string,
    arn: string,
    status: string | undefined,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<TokenPage<ExecutionRow>>;
  listMachineTags(endpoint: string, arn: string, signal: AbortSignal): Promise<Record<string, string>>;
  saveMachineTags(endpoint: string, arn: string, changes: TagChanges, signal: AbortSignal): Promise<void>;
}

export interface Diagnostic {
  severity?: string;
  code?: string;
  message?: string;
  location?: string;
}

export interface NewMachine {
  name: string;
  definition: string;
  roleArn: string;
  type: 'STANDARD' | 'EXPRESS';
  customerKey?: { keyArn: string; reusePeriodSeconds?: number };
  tags: { key: string; value: string }[];
}

export interface CreateApi {
  checkMachineName(endpoint: string, name: string, signal: AbortSignal): Promise<'free' | 'held'>;
  checkDefinition(
    endpoint: string,
    definition: string,
    type: 'STANDARD' | 'EXPRESS',
    signal: AbortSignal,
  ): Promise<{ result: 'valid' } | { result: 'invalid'; diagnostics: Diagnostic[]; truncated: boolean }>;
  createStateMachine(endpoint: string, machine: NewMachine, signal: AbortSignal): Promise<string>;
}

export type EncryptionSetting =
  | { type: 'AWS_OWNED_KEY' }
  | { type: 'CUSTOMER_MANAGED_KMS_KEY'; keyArn: string; reusePeriodSeconds?: number };

export interface EditableValues {
  definition: string;
  roleArn: string | undefined;
  encryption: EncryptionSetting;
}

export interface UpdateApi {
  changesOf(start: EditableValues, now: EditableValues): object;
  updateStateMachine(endpoint: string, arn: string, changes: object, signal: AbortSignal): Promise<void>;
}

export interface ExecutionStart {
  machineArn: string;
  name?: string;
  input: string;
}

export interface ExpressResult {
  status?: string;
  startDate?: Date;
  stopDate?: Date;
  output?: string;
  error?: string;
  cause?: string;
}

export interface StartApi {
  checkExecutionName(endpoint: string, machineArn: string, name: string, signal: AbortSignal): Promise<'free' | 'held'>;
  startExecution(endpoint: string, start: ExecutionStart, signal: AbortSignal): Promise<{ arn: string; startDate?: Date }>;
  startSyncExecution(endpoint: string, start: ExecutionStart, signal: AbortSignal): Promise<ExpressResult>;
}

export interface StudioExecution {
  arn: string;
  name?: string;
  status?: string;
  startDate?: Date;
  stopDate?: Date;
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
  redriveCount?: number;
  redriveDate?: Date;
}

export type ExecutionRead = Found<'execution', StudioExecution>;

export interface HistoryRow {
  id: number;
  type?: string;
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
}

export interface ExecutionApi {
  HISTORY_PAGE_SIZE: number;
  describeExecution(endpoint: string, arn: string, signal: AbortSignal): Promise<ExecutionRead>;
  getExecutionHistory(
    endpoint: string,
    arn: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<TokenPage<HistoryRow>>;
  stopExecution(endpoint: string, arn: string, reason: { error?: string; cause?: string }, signal: AbortSignal): Promise<void>;
  redriveExecution(endpoint: string, arn: string, signal: AbortSignal): Promise<void>;
}

export interface Queries {
  isRunning(read: ExecutionRead | undefined): boolean;
}

export interface Format {
  EXECUTION_STATUSES: readonly string[];
  machineName(arn: string): string | undefined;
  executionName(arn: string): { name: string; machine: string; machineArn: string } | undefined;
  typeWord(type: string | undefined): string;
  machineStatusWord(status: string | undefined): string;
  executionStatusWord(status: string | undefined): string;
  encryptionTypeWord(type: string | undefined): string;
  loggingLevelWord(level: string | undefined): string;
  tracingWord(enabled: boolean | undefined): string;
}

export interface RoleChoice {
  name: string;
  arn: string;
  trustPolicy?: string;
}

export interface RoleChoices {
  ROLE_PAGE_SIZE: number;
  readRolePage(
    endpoint: string,
    marker: string | undefined,
    signal: AbortSignal,
  ): Promise<{ roles: RoleChoice[]; nextMarker?: string }>;
  trustsService(policy: string | undefined, principal: string): boolean;
  roleChoices(endpoint: string | undefined): {
    read(endpoint: string, typed: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<RoleChoice>>;
    optionOf(role: RoleChoice): { value: string; label: string };
  };
}

export interface Tags {
  tagChanges(before: Record<string, string>, after: Record<string, string>): TagChanges;
}

export const machinesApi = (studio: StudioCode) => studio.load<MachinesApi>(`${SOURCE}/machines-api.ts`);
export const machineApi = (studio: StudioCode) => studio.load<MachineApi>(`${SOURCE}/machine-api.ts`);
export const createApi = (studio: StudioCode) => studio.load<CreateApi>(`${SOURCE}/create-api.ts`);
export const updateApi = (studio: StudioCode) => studio.load<UpdateApi>(`${SOURCE}/update-api.ts`);
export const startApi = (studio: StudioCode) => studio.load<StartApi>(`${SOURCE}/start-api.ts`);
export const executionApi = (studio: StudioCode) => studio.load<ExecutionApi>(`${SOURCE}/execution-api.ts`);
export const queries = (studio: StudioCode) => studio.load<Queries>(`${SOURCE}/queries.ts`);
export const statesFormat = (studio: StudioCode) => studio.load<Format>(`${SOURCE}/format.ts`);
export const roleChoicesOf = (studio: StudioCode) => studio.load<RoleChoices>('providers/aws/area/components/role-choices.ts');
export const tagsOf = (studio: StudioCode) => studio.load<Tags>('providers/aws/area/components/tags.ts');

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

/** A time of a direct JSON answer (seconds since the epoch) as the milliseconds the SDK reads it to. */
export function millis(seconds: number | undefined): number | undefined {
  return seconds === undefined ? undefined : Math.round(seconds * 1000);
}

/** The message the emulator refuses `action` with, asked directly; an environment failure when it does not refuse. */
export async function refusalMessage(ctx: Ctx, port: number, action: string, input: object): Promise<string> {
  const answer = await sfn(ctx, port, action, input);
  if (answer.status === 200 || answer.message === null) {
    throw new EnvError(`direct ${action} was not refused with a message: ${String(answer.status)}`);
  }
  return answer.message;
}

/** One event of `GetExecutionHistory`, asked directly. */
export interface DirectEvent {
  id: number;
  type: string;
  [details: string]: unknown;
}

/** The whole history of the execution `arn`, directly, page by page, in the emulator's order. */
export async function historyDirect(ctx: Ctx, port: number, arn: string): Promise<DirectEvent[]> {
  const events: DirectEvent[] = [];
  let token: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const body = await sfnGiven(ctx, port, 'GetExecutionHistory', {
      executionArn: arn,
      ...(token ? { nextToken: token } : {}),
    });
    events.push(...((body.events ?? []) as DirectEvent[]));
    token = typeof body.nextToken === 'string' && body.nextToken !== '' ? body.nextToken : undefined;
    if (token === undefined) return events;
  }
  throw new EnvError(`a direct GetExecutionHistory did not end in ${String(MOST_PAGES)} pages`);
}

/** Whether `action` asked directly with `input` gives a token of a next page. */
export async function givesToken(ctx: Ctx, port: number, action: string, input: object): Promise<boolean> {
  const token = (await sfnGiven(ctx, port, action, input)).nextToken;
  return typeof token === 'string' && token !== '';
}

/** Whether `ListRoles` asked directly with `size` says it is truncated. */
export async function rolesTruncated(ctx: Ctx, port: number, size: number): Promise<boolean> {
  const answer = await iam(ctx, port, 'ListRoles', { MaxItems: String(size) });
  if (answer.status !== 200) throw new EnvError(`direct ListRoles answered ${String(answer.status)}`);
  return element(answer.body, 'IsTruncated') === 'true';
}

// ---------------------------------------------------------------------------------------------------------------
// Direct calls.
// ---------------------------------------------------------------------------------------------------------------

/** A direct answer: its status, its body parsed (or `{}`), and for a refusal the emulator's code and message. */
export interface Answer {
  status: number;
  body: Record<string, unknown>;
  code: string | null;
  message: string | null;
}

function parsed(text: string): Record<string, unknown> {
  if (text.trim() === '') return {};
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function jsonAnswer(answer: DirectAnswer | { error: string } | { status: number; body: string }, what: string): Answer {
  if ('error' in answer) throw new EnvError(`direct ${what}: ${answer.error}`);
  const body = parsed(answer.body);
  const ok = answer.status >= 200 && answer.status < 300;
  const type = typeof body.__type === 'string' ? (body.__type.split('#').at(-1) ?? null) : null;
  const message =
    typeof body.message === 'string' ? body.message : typeof body.Message === 'string' ? body.Message : null;
  return { status: answer.status, body, code: ok ? null : type, message: ok ? null : message };
}

/** A Step Functions action with its input, straight to the emulator; logs its status. */
export async function sfn(ctx: Ctx, port: number, action: string, input: object = {}): Promise<Answer> {
  const answer = jsonAnswer(await directSfn(ctx, port, action, input), action);
  ctx.log(`direct states ${action}: status ${String(answer.status)}${answer.code ? ` ${answer.code}` : ''}`);
  return answer;
}

/** A Step Functions action that must answer 200; an `EnvError` otherwise (a check's Given that does not hold). */
async function sfnGiven(ctx: Ctx, port: number, action: string, input: object): Promise<Record<string, unknown>> {
  const answer = await sfn(ctx, port, action, input);
  if (answer.status !== 200) {
    throw new EnvError(`direct ${action} answered ${String(answer.status)} ${String(answer.code)} ${String(answer.message)}`);
  }
  return answer.body;
}

async function sqs(ctx: Ctx, port: number, action: string, input: object): Promise<Answer> {
  const answer = jsonAnswer(await directSqs(ctx, port, action, input), action);
  ctx.log(`direct sqs ${action}: status ${String(answer.status)}${answer.code ? ` ${answer.code}` : ''}`);
  return answer;
}

async function kms(ctx: Ctx, port: number, action: string, input: object): Promise<Answer> {
  const answer = jsonAnswer(await directKms(ctx, port, action, input), action);
  ctx.log(`direct kms ${action}: status ${String(answer.status)}${answer.code ? ` ${answer.code}` : ''}`);
  return answer;
}

async function iam(ctx: Ctx, port: number, action: string, params: Record<string, string>): Promise<{ status: number; body: string }> {
  const answer = await directIam(ctx, port, action, params);
  if ('error' in answer) throw new EnvError(`direct ${action}: ${answer.error}`);
  ctx.log(`direct iam ${action}: status ${String(answer.status)}`);
  return answer;
}

/** The text of the first XML element `tag` of `xml`; `null` when it has none. */
function element(xml: string, tag: string): string | null {
  const found = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return found === null ? null : (found[1] ?? '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** A state machine as `DescribeStateMachine` reports it. */
export interface DirectMachine {
  stateMachineArn: string;
  name: string;
  status?: string;
  definition: string;
  roleArn: string;
  type: string;
  creationDate: number;
  revisionId?: string;
  encryptionConfiguration?: { type?: string; kmsKeyId?: string; kmsDataKeyReusePeriodSeconds?: number };
  loggingConfiguration?: { level?: string };
  tracingConfiguration?: { enabled?: boolean };
}

/** `DescribeStateMachine arn`: the machine. A read the emulator refuses throws; that a machine is no longer held is
 * asked with `ListStateMachines` (`machineListed`), which names no code. */
export async function machineDirect(ctx: Ctx, port: number, arn: string): Promise<DirectMachine> {
  return (await sfnGiven(ctx, port, 'DescribeStateMachine', { stateMachineArn: arn })) as unknown as DirectMachine;
}

/** Whether `ListStateMachines`, asked directly, lists the machine `arn`. */
export async function machineListed(ctx: Ctx, port: number, arn: string): Promise<boolean> {
  return (await machinesDirect(ctx, port)).some((row) => row.stateMachineArn === arn);
}

/** A row of `ListStateMachines`. */
export interface DirectMachineRow {
  stateMachineArn: string;
  name: string;
  type: string;
  creationDate: number;
}

/** Every state machine the emulator lists, page by page, in its order. */
export async function machinesDirect(ctx: Ctx, port: number): Promise<DirectMachineRow[]> {
  const rows: DirectMachineRow[] = [];
  let token: string | undefined;
  for (let i = 0; i < 200; i++) {
    const body = await sfnGiven(ctx, port, 'ListStateMachines', { maxResults: 1000, ...(token ? { nextToken: token } : {}) });
    rows.push(...((body.stateMachines ?? []) as DirectMachineRow[]));
    token = typeof body.nextToken === 'string' && body.nextToken !== '' ? body.nextToken : undefined;
    if (token === undefined) return rows;
  }
  throw new EnvError('ListStateMachines gave more than 200 pages');
}

/** The ARNs of the machines the emulator lists with the name `name`. */
export async function machinesNamed(ctx: Ctx, port: number, name: string): Promise<DirectMachineRow[]> {
  return (await machinesDirect(ctx, port)).filter((row) => row.name === name);
}

/** The tags of `arn`, as `ListTagsForResource` reports them. */
export async function tagsDirect(ctx: Ctx, port: number, arn: string): Promise<Record<string, string>> {
  const body = await sfnGiven(ctx, port, 'ListTagsForResource', { resourceArn: arn });
  const tags: Record<string, string> = {};
  for (const tag of (body.tags ?? []) as { key: string; value: string }[]) tags[tag.key] = tag.value;
  return tags;
}

/** An execution as `DescribeExecution` reports it. */
export interface DirectExecution {
  executionArn: string;
  stateMachineArn: string;
  name: string;
  status: string;
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
  startDate: number;
  stopDate?: number;
  redriveCount?: number;
  redriveDate?: number;
  redriveStatus?: string;
}

/** `DescribeExecution arn`: the execution. A read the emulator refuses throws. */
export async function executionDirect(ctx: Ctx, port: number, arn: string): Promise<DirectExecution> {
  return (await sfnGiven(ctx, port, 'DescribeExecution', { executionArn: arn })) as unknown as DirectExecution;
}

/** A row of `ListExecutions`. */
export interface DirectExecutionRow {
  executionArn: string;
  name: string;
  status: string;
  startDate?: number;
  stopDate?: number;
}

/** Every execution the emulator lists of the machine `arn`, newest first, page by page. */
export async function executionsDirect(ctx: Ctx, port: number, arn: string): Promise<DirectExecutionRow[]> {
  const rows: DirectExecutionRow[] = [];
  let token: string | undefined;
  for (let i = 0; i < 100; i++) {
    const body = await sfnGiven(ctx, port, 'ListExecutions', {
      stateMachineArn: arn,
      maxResults: 1000,
      ...(token ? { nextToken: token } : {}),
    });
    rows.push(...((body.executions ?? []) as DirectExecutionRow[]));
    token = typeof body.nextToken === 'string' && body.nextToken !== '' ? body.nextToken : undefined;
    if (token === undefined) return rows;
  }
  throw new EnvError('ListExecutions gave more than 100 pages');
}

/** Waits up to `boundMs` for the execution `arn` to end; the execution as it ended. */
export async function endedDirect(ctx: Ctx, port: number, arn: string, boundMs = 30_000): Promise<DirectExecution> {
  let last = await executionDirect(ctx, port, arn);
  await waitFor(boundMs, async () => {
    last = await executionDirect(ctx, port, arn);
    return last.status !== 'RUNNING' ? true : undefined;
  });
  if (last.status === 'RUNNING') throw new EnvError(`the execution ${arn} did not end within ${String(boundMs / 1000)} s`);
  return last;
}

/** A date of the emulator's JSON answer (seconds since the epoch) as an ISO text. */
export function isoOf(seconds: number | undefined): string | null {
  return seconds === undefined ? null : new Date(seconds * 1000).toISOString();
}

// ---------------------------------------------------------------------------------------------------------------
// Definitions (test-criteria.md, header).
// ---------------------------------------------------------------------------------------------------------------

/** A Pass machine: one `Pass` state that ends. */
export const PASS_DEFINITION = JSON.stringify({ StartAt: 'P', States: { P: { Type: 'Pass', End: true } } });

/** A wait machine: one `Wait` state of 300 seconds. */
export const WAIT_DEFINITION = JSON.stringify({ StartAt: 'W', States: { W: { Type: 'Wait', Seconds: 300, End: true } } });

/** A choice machine: a `Choice` on `$.fail` to a `Fail` state (`Boom`, `On purpose`) when true, else `Succeed`. */
export const CHOICE_DEFINITION = JSON.stringify({
  StartAt: 'C',
  States: {
    C: {
      Type: 'Choice',
      Choices: [{ Variable: '$.fail', BooleanEquals: true, Next: 'F' }],
      Default: 'S',
    },
    F: { Type: 'Fail', Error: 'Boom', Cause: 'On purpose' },
    S: { Type: 'Succeed' },
  },
});

export const FAIL_ERROR = 'Boom';
export const FAIL_CAUSE = 'On purpose';

function trustPolicy(service: string): string {
  return JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }],
  });
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes.
// ---------------------------------------------------------------------------------------------------------------

/** A queue a check made: its name, the URL the emulator returned and its ARN. */
export interface MadeQueue {
  name: string;
  url: string;
  arn: string;
}

/** What a machine is made with besides its name, definition and role. */
export interface MachineOptions {
  type?: 'STANDARD' | 'EXPRESS';
  tags?: Record<string, string>;
}

/**
 * The roles, machines, executions, queues and keys a check makes directly on the emulator on `port`, each named under
 * the check's prefix. Making one that the emulator refuses is an environment failure: the check's Given would not hold.
 */
export class StatesSeeded {
  private readonly roles: { name: string; policies: string[] }[] = [];
  private readonly keys: string[] = [];
  private readonly aliases: string[] = [];

  constructor(
    private readonly ctx: Ctx,
    readonly port: number,
    readonly prefix: string,
  ) {
    ctx.own(this);
  }

  private named(name: string): void {
    if (!name.startsWith(this.prefix)) throw new Error(`${name} is not under the check's prefix ${this.prefix}`);
  }

  /** A role `name` trusted by `service` (`states.amazonaws.com` or `lambda.amazonaws.com`); its ARN. */
  async role(name: string, service: 'states.amazonaws.com' | 'lambda.amazonaws.com'): Promise<string> {
    this.named(name);
    const made = await iam(this.ctx, this.port, 'CreateRole', { RoleName: name, AssumeRolePolicyDocument: trustPolicy(service) });
    if (made.status !== 200) throw new EnvError(`direct CreateRole ${name} answered ${String(made.status)} ${made.body}`);
    this.roles.push({ name, policies: [] });
    const arn = element(made.body, 'Arn');
    if (arn === null || arn === '') throw new EnvError(`the emulator gave the role ${name} no Arn`);
    return arn;
  }

  /** A trusted role: Step Functions may assume it (test-criteria.md, header). */
  trustedRole(name: string): Promise<string> {
    return this.role(name, 'states.amazonaws.com');
  }

  /** A plain role: it trusts `lambda.amazonaws.com` only (test-criteria.md, header). */
  plainRole(name: string): Promise<string> {
    return this.role(name, 'lambda.amazonaws.com');
  }

  /** Puts the inline policy `policyName` holding `statement` on the role `roleName`, made by this check. */
  async allow(roleName: string, policyName: string, statement: object): Promise<void> {
    const role = this.roles.find((each) => each.name === roleName);
    if (role === undefined) throw new Error(`the role ${roleName} was not made by this check`);
    const put = await iam(this.ctx, this.port, 'PutRolePolicy', {
      RoleName: roleName,
      PolicyName: policyName,
      PolicyDocument: JSON.stringify({ Version: '2012-10-17', Statement: [statement] }),
    });
    if (put.status !== 200) throw new EnvError(`direct PutRolePolicy ${roleName} answered ${String(put.status)} ${put.body}`);
    role.policies.push(policyName);
  }

  /** `CreateStateMachine name`; its ARN as returned. */
  async machine(name: string, definition: string, roleArn: string, options: MachineOptions = {}): Promise<string> {
    this.named(name);
    const body = await sfnGiven(this.ctx, this.port, 'CreateStateMachine', {
      name,
      definition,
      roleArn,
      type: options.type ?? 'STANDARD',
      ...(options.tags === undefined
        ? {}
        : { tags: Object.entries(options.tags).map(([key, value]) => ({ key, value })) }),
    });
    const arn = body.stateMachineArn;
    if (typeof arn !== 'string' || arn === '') throw new EnvError(`the emulator gave ${name} no stateMachineArn`);
    return arn;
  }

  /** `DeleteStateMachine arn`, as an app would while a screen shows the machine. */
  async deleteMachine(arn: string): Promise<void> {
    await sfnGiven(this.ctx, this.port, 'DeleteStateMachine', { stateMachineArn: arn });
  }

  /** `StartExecution` of the machine `machineArn` named `name` with `input`; the execution's ARN as returned. */
  async start(machineArn: string, name: string, input: unknown): Promise<string> {
    const body = await sfnGiven(this.ctx, this.port, 'StartExecution', {
      stateMachineArn: machineArn,
      name,
      input: JSON.stringify(input),
    });
    const arn = body.executionArn;
    if (typeof arn !== 'string' || arn === '') throw new EnvError(`the emulator gave the execution ${name} no executionArn`);
    return arn;
  }

  /** Starts an execution and waits until it has ended; the execution's ARN and how it ended. */
  async run(machineArn: string, name: string, input: unknown): Promise<DirectExecution> {
    return endedDirect(this.ctx, this.port, await this.start(machineArn, name, input));
  }

  /** `StopExecution arn`, as the cleanup of a check that leaves one running does. */
  async stop(arn: string): Promise<void> {
    await sfn(this.ctx, this.port, 'StopExecution', { executionArn: arn });
  }

  /** A queue `name`; its URL and ARN. */
  async queue(name: string): Promise<MadeQueue> {
    this.named(name);
    const made = await sqs(this.ctx, this.port, 'CreateQueue', { QueueName: name });
    if (made.status !== 200 || typeof made.body.QueueUrl !== 'string') {
      throw new EnvError(`direct CreateQueue ${name} answered ${String(made.status)}`);
    }
    const url = made.body.QueueUrl;
    const read = await sqs(this.ctx, this.port, 'GetQueueAttributes', { QueueUrl: url, AttributeNames: ['QueueArn'] });
    const arn = (read.body.Attributes as Record<string, string> | undefined)?.QueueArn;
    if (arn === undefined) throw new EnvError(`the emulator gave the queue ${name} no QueueArn`);
    return { name, url, arn };
  }

  /** A symmetric KMS key with the alias `alias/<name>`; its ARN. */
  async key(name: string): Promise<string> {
    this.named(name);
    const made = await kms(this.ctx, this.port, 'CreateKey', { Description: name });
    const metadata = made.body.KeyMetadata as { Arn?: string; KeyId?: string } | undefined;
    if (made.status !== 200 || metadata?.Arn === undefined) throw new EnvError(`direct CreateKey answered ${String(made.status)}`);
    this.keys.push(metadata.Arn);
    const alias = `alias/${name}`;
    const aliased = await kms(this.ctx, this.port, 'CreateAlias', { AliasName: alias, TargetKeyId: metadata.KeyId });
    if (aliased.status !== 200) throw new EnvError(`direct CreateAlias ${alias} answered ${String(aliased.status)}`);
    this.aliases.push(alias);
    return metadata.Arn;
  }

  /** Stops and deletes the machines under the prefix, deletes its queues and roles, schedules its keys' deletion. */
  async dispose(): Promise<void> {
    const { ctx, port } = this;
    try {
      for (const row of await machinesDirect(ctx, port)) {
        if (!row.name.startsWith(this.prefix)) continue;
        if (row.type === 'STANDARD') {
          try {
            for (const execution of await executionsDirect(ctx, port, row.stateMachineArn)) {
              if (execution.status === 'RUNNING') await this.stop(execution.executionArn);
            }
          } catch (e) {
            ctx.log(`cleanup of the executions of ${row.name} failed: ${(e as Error).message}`);
          }
        }
        await sfn(ctx, port, 'DeleteStateMachine', { stateMachineArn: row.stateMachineArn });
      }
    } catch (e) {
      ctx.log(`cleanup of the state machines ${this.prefix}* failed: ${(e as Error).message}`);
    }
    try {
      const listed = await sqs(ctx, port, 'ListQueues', { QueueNamePrefix: this.prefix, MaxResults: 1000 });
      for (const url of (listed.body.QueueUrls ?? []) as string[]) await sqs(ctx, port, 'DeleteQueue', { QueueUrl: url });
    } catch (e) {
      ctx.log(`cleanup of the queues ${this.prefix}* failed: ${(e as Error).message}`);
    }
    for (const role of this.roles) {
      try {
        for (const policy of role.policies) await iam(ctx, port, 'DeleteRolePolicy', { RoleName: role.name, PolicyName: policy });
        await iam(ctx, port, 'DeleteRole', { RoleName: role.name });
      } catch (e) {
        ctx.log(`cleanup of the role ${role.name} failed: ${(e as Error).message}`);
      }
    }
    for (const alias of this.aliases) {
      try {
        await kms(ctx, port, 'DeleteAlias', { AliasName: alias });
      } catch (e) {
        ctx.log(`cleanup of the alias ${alias} failed: ${(e as Error).message}`);
      }
    }
    for (const key of this.keys) {
      try {
        await kms(ctx, port, 'ScheduleKeyDeletion', { KeyId: key, PendingWindowInDays: 7 });
      } catch (e) {
        ctx.log(`cleanup of the key ${key} failed: ${(e as Error).message}`);
      }
    }
  }
}
