// The emulator side and the words of Step Functions' screens (test-criteria.md, issue 86), for the `states-*.spec.ts`
// checks.
//
// - Direct calls: `directSfn` of `support/aws-clients.ts` and `directIam`, `directSqs` and `directKms` of
//   `support/aws-clients-general.ts`, straight to the emulator, SigV4-signed with the key it wrote for this run, TLS
//   verified against its `ca.pem`, never through the engine.
// - `StatesSeeded`: the roles, state machines, executions, queues and keys a check makes, every name under the check's
//   prefix `<p>`. When the check ends it stops every running execution of the emulator's machines under `<p>`, deletes
//   those machines (those Studio's actions made included), the queues under `<p>` and the roles it made, and schedules
//   the deletion of its keys.
// - The definitions of test-criteria.md's header: a Pass machine, a wait machine, a choice machine.
// - The screens' words (requirement.md, section 4) and readers of what a screen shows. The words are the
//   requirement's, written here; nothing is read from Studio's source.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { directSfn } from '../../support/aws-clients';
import { directIam, directKms, directSqs, type DirectAnswer } from '../../support/aws-clients-general';
import { EnvError, expect, type Ctx } from '../../support/check';
import { ACTION, heading } from '../../support/frame';
import { creationDateText, SEOUL } from '../../support/service-screens';
import { waitFor } from '../../support/wait';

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
}

/** `DescribeStateMachine arn`: the machine, or `null` when the emulator holds none of that ARN. */
export async function machineDirect(ctx: Ctx, port: number, arn: string): Promise<DirectMachine | null> {
  const answer = await sfn(ctx, port, 'DescribeStateMachine', { stateMachineArn: arn });
  if (answer.status === 200) return answer.body as unknown as DirectMachine;
  if (answer.code === 'StateMachineDoesNotExist') return null;
  throw new EnvError(`direct DescribeStateMachine answered ${String(answer.status)} ${String(answer.code)}`);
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
  redriveStatus?: string;
}

/** `DescribeExecution arn`: the execution, or `null` when the emulator holds none of that ARN. */
export async function executionDirect(ctx: Ctx, port: number, arn: string): Promise<DirectExecution | null> {
  const answer = await sfn(ctx, port, 'DescribeExecution', { executionArn: arn });
  if (answer.status === 200) return answer.body as unknown as DirectExecution;
  if (answer.code === 'ExecutionDoesNotExist') return null;
  throw new EnvError(`direct DescribeExecution answered ${String(answer.status)} ${String(answer.code)}`);
}

/** A row of `ListExecutions`. */
export interface DirectExecutionRow {
  executionArn: string;
  name: string;
  status: string;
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
  let last: DirectExecution | null = null;
  await waitFor(boundMs, async () => {
    last = await executionDirect(ctx, port, arn);
    return last !== null && last.status !== 'RUNNING' ? true : undefined;
  });
  const ended = last as DirectExecution | null;
  if (ended === null || ended.status === 'RUNNING') {
    throw new EnvError(`the execution ${arn} did not end within ${String(boundMs / 1000)} s`);
  }
  return ended;
}

/** The messages a queue holds, read outside and left there (visibility 0), up to 10. */
export async function messagesDirect(ctx: Ctx, port: number, url: string): Promise<string[]> {
  const answer = await sqs(ctx, port, 'ReceiveMessage', {
    QueueUrl: url,
    MaxNumberOfMessages: 10,
    VisibilityTimeout: 0,
    WaitTimeSeconds: 1,
  });
  if (answer.status !== 200) throw new EnvError(`direct ReceiveMessage answered ${String(answer.status)}`);
  return ((answer.body.Messages ?? []) as { Body: string }[]).map((m) => m.Body);
}

/** A date of the emulator's JSON answer (seconds since the epoch) as an ISO text. */
export function isoOf(seconds: number | undefined): string | null {
  return seconds === undefined ? null : new Date(seconds * 1000).toISOString();
}

/** How Studio draws a date of the emulator's answer in the checks' time zone, Seoul (`test.use({ timezoneId })`). */
export function dateText(seconds: number | undefined): string {
  return creationDateText(isoOf(seconds), SEOUL);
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

// ---------------------------------------------------------------------------------------------------------------
// The screens' paths and words (requirement.md, sections 3 and 4).
// ---------------------------------------------------------------------------------------------------------------

export const STATES_PATH = '/aws/states';
export const STATE_MACHINES_PATH = '/aws/states/state-machines';
export const CREATE_PATH = '/aws/states/state-machines/create';
/** S3's path for the machine `arn`, its ARN one segment below `machine/`. */
export function machinePath(arn: string): string {
  return `${STATE_MACHINES_PATH}/machine/${encodeURIComponent(arn)}`;
}
/** S4's path. */
export function editPath(arn: string): string {
  return `${machinePath(arn)}/edit`;
}
/** S5's path. */
export function startPath(arn: string): string {
  return `${machinePath(arn)}/start`;
}
/** S6's path for the execution `arn`. */
export function executionPath(arn: string): string {
  return `${STATES_PATH}/executions/execution/${encodeURIComponent(arn)}`;
}
/** An execution's ARN formed from its machine's (every execution ARN of the probes reads so). */
export function executionArnOf(machineArn: string, name: string): string {
  return `${machineArn.replace(':stateMachine:', ':execution:')}:${name}`;
}

/** The requirement's table of the service's entries ("The service's entries"), in its order. */
export const ENTRIES: { label: string; path: string; screen: boolean }[] = [
  { label: 'State machines', path: '/aws/states/state-machines', screen: true },
  { label: 'Activities', path: '/aws/states/activities', screen: false },
  { label: 'Executions', path: '/aws/states/executions', screen: false },
  { label: 'State machine aliases', path: '/aws/states/state-machine-aliases', screen: false },
  { label: 'State machine versions', path: '/aws/states/state-machine-versions', screen: false },
];
export const EXECUTIONS_ENTRY = { path: '/aws/states/executions', shownPlace: "a state machine's page" };

export const NAVIGATION_HEADER = 'Step Functions';
export const STATE_MACHINES = 'State machines';
export const CREATE_STATE_MACHINE = 'Create state machine';
export const START_EXECUTION = 'Start execution';
export const EDIT = 'Edit';
export const DELETE = 'Delete';
export const MANAGE_TAGS = 'Manage tags';
export const CREATE = 'Create';
export const SAVE = 'Save';
export const START = 'Start';
export const STOP = 'Stop';
export const REDRIVE = 'Redrive';
export const REFRESH = 'Refresh';
export const CHECK_DEFINITION = 'Check definition';

export const STANDARD = 'Standard';
export const EXPRESS = 'Express';
export const ACTIVE = 'Active';
export const DELETING = 'Deleting';
export const SUCCEEDED = 'Succeeded';
export const FAILED = 'Failed';
export const RUNNING = 'Running';
export const ABORTED = 'Aborted';
export const AWS_OWNED_KEY = 'AWS owned key';
export const CUSTOMER_KEY = 'Customer managed KMS key';
export const OFF = 'Off';
export const TRUSTS_STEP_FUNCTIONS = 'Trusts Step Functions';

export const STATE_MACHINE_NOT_FOUND = 'State machine not found';
export const EXECUTION_NOT_FOUND = 'Execution not found';
export const NO_EXECUTIONS = 'No executions';
export const NO_EXECUTIONS_WITH_STATUS = 'No executions with this status';
export const EXPRESS_EXECUTIONS =
  'The emulator lists no executions of an Express state machine. Start one to see its result.';
export const EXPRESS_RESULT_NOTE = 'This result is shown once: the emulator keeps no Express execution to read again.';
export const DEFINITION_VALID = 'The definition is valid.';
export const TWO_PROBLEMS = 'The emulator found 2 problems in the definition.';
export const DELETING_REASON = 'The state machine is being deleted.';

export const created = (name: string) => `State machine ${name} created.`;
export const saved = (name: string) => `State machine ${name} saved.`;
export const deleted = (name: string) => `State machine ${name} deleted.`;
export const tagsSaved = (name: string) => `Tags of ${name} saved.`;
export const started = (name: string) => `Execution ${name} started.`;
export const stopped = (name: string) => `Execution ${name} stopped.`;
export const redriven = (name: string) => `Execution ${name} redriven.`;
export const nameHeld = (name: string) =>
  `A state machine named ${name} already exists. Creating it again would return the existing one.`;
export const executionNameUsed = (name: string) =>
  `This state machine already has an execution named ${name}. Starting it again would return that execution.`;

/** The definition as S3 draws it for reading: the stored text parsed as JSON, indented by two spaces. */
export function indented(text: string): string {
  return JSON.stringify(JSON.parse(text), null, 2);
}

// ---------------------------------------------------------------------------------------------------------------
// Readers.
// ---------------------------------------------------------------------------------------------------------------

const wrapper = createWrapper();
/** A selector of Cloudscape's, usable inside a scoped locator (no leading `body`). */
function rel(selector: { toSelector(): string }): string {
  return selector.toSelector().replace(/^body /, '');
}
/** The part of a selector below its component's root, for a locator that is that root. */
function inside(selector: { toSelector(): string }): string {
  return rel(selector).replace(/^\[class\*="awsui_root_\w+"\] /, '');
}

const TABLE = rel(wrapper.findTable());
const ALERT = rel(wrapper.findAlert());
const CONTAINER = rel(wrapper.findContainer());
const FORM_FIELD_ERROR = inside(wrapper.findFormField().findError());
const NEXT_PAGE = inside(wrapper.findPagination().findNextPageButton());
const PREVIOUS_PAGE = inside(wrapper.findPagination().findPreviousPageButton());
const SELECT = rel(wrapper.findSelect());
const SELECT_TRIGGER = inside(wrapper.findSelect().findTrigger());
const SELECT_OPEN = inside(wrapper.findSelect().findDropdown().findOpenDropdown());
const SELECT_FILTER = inside(wrapper.findSelect().findFilteringInput().findNativeInput());
const MODAL = wrapper.findModal().toSelector();
const EDITOR_ROWS = rel(wrapper.findAttributeEditor().findRows());
function optionByValue(value: string): string {
  return inside(wrapper.findSelect().findDropdown().findOptionByValue(value));
}
function editorInput(row: number, column: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findField(column).findControl().findInput().findNativeInput());
}
function editorRemove(row: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findRemoveButton());
}

/** Opens `path` and waits for its `h1` `name`. */
export async function open(page: Page, path: string, h1: string): Promise<void> {
  await page.goto(path);
  await expect(heading(page, h1), `the h1 "${h1}" at ${path}`).toBeVisible({ timeout: 15_000 });
}

/** The name a machine's ARN ends with. */
export function nameOf(arn: string): string {
  return arn.slice(arn.lastIndexOf(':') + 1);
}

/** Opens S3 of the machine `arn` and waits for its details. */
export async function openMachine(page: Page, arn: string): Promise<void> {
  await open(page, machinePath(arn), nameOf(arn));
  await expect(page.getByRole('heading', { name: 'Details', exact: true }).first()).toBeVisible({ timeout: 15_000 });
}

/** The Cloudscape table of the page whose header is the heading `title` (`Executions`, `Tags`, `History`). */
export function tableTitled(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator(TABLE)
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .first();
}

/**
 * `text`, the emulator's reason, message or cause a scenario line names; a direct answer without one means the Given
 * does not hold.
 */
export function required(text: string | null | undefined, what: string): string {
  if (text === null || text === undefined || text.trim() === '') throw new EnvError(`the emulator gave no ${what}`);
  return text;
}

/** The most rows and columns a table reader asks for (S1 shows 25 rows a page, the history at most 100). */
const ROWS_BOUND = 100;

/**
 * The data rows of the table `table` as shown, each a record of its column headings' texts to its cells' texts (the
 * selection column, the cell holding the row's selection area, and a column without a heading left out). Rows, cells,
 * headings and selection areas are found with Cloudscape's table selectors (`findRows`, `findBodyCell`,
 * `findColumnHeaders`, `findRowSelectionArea`); a row lacking a cell of a headed column is not a data row.
 */
export async function rowsOf(table: Locator): Promise<Record<string, string>[]> {
  const headers = inside(wrapper.findTable().findColumnHeaders());
  const rows = inside(wrapper.findTable().findRows());
  const columns = await table.locator(headers).count();
  const count = Math.min(await table.locator(rows).count(), ROWS_BOUND);
  const cells: string[][] = [];
  const selections: string[] = [];
  for (let r = 1; r <= count; r++) {
    const row: string[] = [];
    for (let c = 1; c <= columns; c++) row.push(inside(wrapper.findTable().findBodyCell(r, c)));
    cells.push(row);
    selections.push(inside(wrapper.findTable().findRowSelectionArea(r)));
  }
  return table.evaluate(
    (root, { headers, cells, selections }) => {
      const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      const names = [...root.querySelectorAll(headers)].map((th) => norm(th.textContent));
      const read: Record<string, string>[] = [];
      cells.forEach((row, r) => {
        const selection = root.querySelector(selections[r] ?? '');
        const record: Record<string, string> = {};
        let whole = true;
        row.forEach((selector, i) => {
          const name = names[i] ?? '';
          if (name === '') return;
          const cell = root.querySelector(selector);
          if (selection !== null && cell !== null && cell.contains(selection)) return;
          if (cell === null) whole = false;
          else record[name] = norm(cell.textContent);
        });
        if (whole) read.push(record);
      });
      return read;
    },
    { headers, cells, selections },
  );
}

/** The text a table says in place of rows (its empty slot), white space folded; '' when it shows rows. */
export async function emptyText(table: Locator): Promise<string> {
  const slot = table.locator(inside(wrapper.findTable().findEmptySlot()));
  if ((await slot.count()) === 0) return '';
  return ((await slot.first().textContent()) ?? '').replace(/\s+/g, ' ').trim();
}

/** Waits until the table's loading text is gone and its rows or its empty slot are shown. */
export async function settled(table: Locator, what: string): Promise<void> {
  const loading = table.locator(inside(wrapper.findTable().findLoadingText()));
  await expect(loading, `${what}: read`).toHaveCount(0, { timeout: 20_000 });
}

const FIRST_PAIR = wrapper.findKeyValuePairs().findItems().get(1);
/** The pairs of Cloudscape's key-value lists, and a pair's label and value as selectors below the pair. */
const PAIR = rel(wrapper.findKeyValuePairs().findItems());
const PAIR_LABEL = FIRST_PAIR.findLabel().toSelector().slice(FIRST_PAIR.toSelector().length).trim();
const PAIR_VALUE = FIRST_PAIR.findValue().toSelector().slice(FIRST_PAIR.toSelector().length).trim();

/** The text of the value of `label` in the key-value pairs inside `scope`; `null` when it has no such label. */
export async function valueOf(scope: Locator, label: string): Promise<string | null> {
  return scope.evaluate(
    (root, { wanted, pair, pairLabel, pairValue }) => {
      const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      for (const item of root.querySelectorAll(pair)) {
        const label = item.querySelector(pairLabel);
        const value = item.querySelector(pairValue);
        if (label !== null && value !== null && norm(label.textContent) === wanted) return norm(value.textContent);
      }
      return null;
    },
    { wanted: label, pair: PAIR, pairLabel: PAIR_LABEL, pairValue: PAIR_VALUE },
  );
}

/** Waits until the value of `label` on the page holds `want` (a copy control beside a value adds no text of its own). */
export async function expectValue(page: Page, label: string, want: string): Promise<void> {
  await expect
    .poll(() => valueOf(page.getByRole('main'), label), { message: `"${label}" holds "${want}"`, timeout: 15_000 })
    .toContain(want);
}

/** The flash items of type `type`, as one locator. */
export function flashItems(page: Page, type: 'success' | 'error' | 'info' | 'warning'): Locator {
  return page.locator(wrapper.findFlashbar().findItemsByType(type).toSelector());
}

/** Waits for one flash item of `type` holding every text of `texts`. */
export async function expectFlash(page: Page, type: 'success' | 'error' | 'info' | 'warning', ...texts: string[]): Promise<void> {
  let item = flashItems(page, type);
  for (const text of texts) item = item.filter({ hasText: text });
  await expect(item, `a ${type} flash holding ${texts.map((t) => `"${t}"`).join(', ')}`).toHaveCount(1, { timeout: 20_000 });
}

/** The open dialog: Cloudscape's modal that is shown. */
export function dialogOf(page: Page): Locator {
  return page.locator(MODAL).filter({ visible: true });
}

/** The alerts inside `scope`. */
export function alertsIn(scope: Locator): Locator {
  return scope.locator(ALERT);
}

/** The error text of the form field labelled `label` on the page. */
export function fieldError(page: Page, label: string): Locator {
  return page
    .getByRole('main')
    .locator(rel(wrapper.findFormField()))
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator(FORM_FIELD_ERROR)
    .first();
}

/** A container of the page whose header is the heading `title`. */
export function containerTitled(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator(CONTAINER)
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .last();
}

/** The code text of the container titled `title` (S3's definition, S6's input and output), as drawn. */
export async function codeOf(page: Page, title: string): Promise<string> {
  // The text is drawn by Cloudscape's `Box variant="code"`, a `code` element (its role `code`).
  const code = containerTitled(page, title).getByRole('code').first();
  return ((await code.innerText({ timeout: 15_000 })) ?? '').replace(/ /g, ' ').trim();
}

/** The next and previous page buttons of `table`. */
export function pagesOf(table: Locator) {
  return { next: table.locator(NEXT_PAGE).first(), previous: table.locator(PREVIOUS_PAGE).first() };
}

/** The most times a check presses "Load more" in a select to reach its option (the emulator holds other checks'). */
const LOAD_MORE_BOUND = 40;

/**
 * Opens the one select inside `scope` and brings its option `value` into the list: the role and key choices of S2 and
 * S4 have no search and read a page at a time, so "Load more" at the list's end is pressed until the option is
 * listed. A select that has a search is searched for `find` first, when given. Leaves the list open.
 */
async function openToOption(scope: Locator, value: string, find?: string): Promise<Locator> {
  const select = scope.locator(SELECT).first();
  await select.locator(SELECT_TRIGGER).click(ACTION);
  const open = select.locator(SELECT_OPEN);
  await expect(open, 'the list of the select').toBeVisible(ACTION);
  const search = select.locator(SELECT_FILTER);
  if (find !== undefined && (await search.count()) > 0) await search.fill(find, ACTION);
  const option = select.locator(optionByValue(value));
  const more = open.getByRole('button', { name: 'Load more', exact: true });
  for (let i = 0; i < LOAD_MORE_BOUND; i++) {
    await expect(option.or(more).first(), `the option ${value}, or "Load more"`).toBeVisible({ timeout: 20_000 });
    if (await option.isVisible()) return option;
    await more.click(ACTION);
  }
  await expect(option, `the option ${value}`).toBeVisible({ timeout: 20_000 });
  return option;
}

/** In the one select inside `scope`: opens it, brings the option `value` into the list (`openToOption`), chooses it. */
export async function chooseOption(scope: Locator, value: string, find?: string): Promise<void> {
  const select = scope.locator(SELECT).first();
  const option = await openToOption(scope, value, find);
  await option.click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list after the choice').toHaveCount(0);
}

/** The option `value` of the select inside `scope`, opened and brought into the list (`openToOption`); left open. */
export async function offeredOption(scope: Locator, value: string, find: string): Promise<Locator> {
  return openToOption(scope, value, find);
}

/** Closes the open select of `scope` with nothing chosen. */
export async function closeSelect(scope: Locator): Promise<void> {
  await scope.page().keyboard.press('Escape');
  await expect(scope.locator(SELECT).first().locator(SELECT_OPEN), 'the list after Escape').toHaveCount(0);
}

/** What the select inside `scope` shows as chosen. */
export function selectShown(scope: Locator): Locator {
  return scope.locator(SELECT).first().locator(SELECT_TRIGGER);
}

/** Whether a request the page sent is the Step Functions action `action`. */
function isAction(headers: Record<string, string>, action: string): boolean {
  return headers['x-amz-target'] === `AWSStepFunctions.${action}`;
}

/** Runs `act` and waits for the page's answer to the Step Functions action `action`. */
export async function answered(page: Page, action: string, act: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse((r) => isAction(r.request().headers(), action), { timeout: 30_000 });
  await act();
  await answer;
}

// --- S1 ---

/** The parts of S1 a check acts on. */
export function listScreen(page: Page) {
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();
  return {
    main,
    table,
    link: (name: string) => table.getByRole('link', { name, exact: true }),
    radio: (name: string) => main.getByRole('radio', { name, exact: true }),
    del: main.getByRole('button', { name: DELETE, exact: true }),
    create: main.getByRole('link', { name: CREATE_STATE_MACHINE, exact: true }).first(),
    refresh: main.getByRole('button', { name: REFRESH, exact: true }),
    ...pagesOf(table),
  };
}

/** The most pages of S1 a check goes through to find its machine (the emulator holds other checks' machines). */
const PAGES_BOUND = 60;

/** Waits until S1 has read its page. */
export async function listSettled(page: Page): Promise<void> {
  const s = listScreen(page);
  await settled(s.table, 'the state machines');
  await expect(s.refresh, 'the list has been read').toBeEnabled({ timeout: 20_000 });
}

/**
 * On S1, goes from the page shown through the following pages until one shows the machine `name`; returns its row as
 * shown, or `null` when no page up to the last (bounded) shows it.
 */
export async function findMachineRow(page: Page, name: string): Promise<Record<string, string> | null> {
  const s = listScreen(page);
  for (let i = 0; i < PAGES_BOUND; i++) {
    await listSettled(page);
    const row = (await rowsOf(s.table)).find((each) => each.Name === name);
    if (row !== undefined) return row;
    if (!(await s.next.isEnabled())) return null;
    await answered(page, 'ListStateMachines', () => s.next.click(ACTION));
  }
  return null;
}

// --- S3 ---

/** The parts of S3 a check acts on. */
export function machineScreen(page: Page) {
  const main = page.getByRole('main');
  const executions = tableTitled(page, 'Executions');
  const tags = tableTitled(page, 'Tags');
  return {
    main,
    executions,
    tags,
    button: (name: string) => main.getByRole('button', { name, exact: true }).first(),
    link: (name: string) => main.getByRole('link', { name, exact: true }).first(),
    refresh: main.getByRole('button', { name: REFRESH, exact: true }).first(),
    executionLink: (name: string) => executions.getByRole('link', { name, exact: true }),
    status: executions,
    ...pagesOf(executions),
  };
}

/** S3's executions as shown once read: name and status of each row. */
export async function executionRows(page: Page): Promise<Record<string, string>[]> {
  const table = machineScreen(page).executions;
  await settled(table, 'the executions');
  return rowsOf(table);
}

/** The tags S3 shows, as `key=value` texts, sorted. */
export async function shownTags(page: Page): Promise<string[]> {
  const table = machineScreen(page).tags;
  await settled(table, 'the tags');
  return (await rowsOf(table)).map((r) => `${r.Key ?? ''}=${r.Value ?? ''}`).sort();
}

// --- S2, S4 ---

/** The parts of S2 and S4 a check acts on. */
export function formScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    name: main.getByRole('textbox', { name: 'Name', exact: true }),
    type: (label: 'Standard' | 'Express') => main.getByRole('radio', { name: new RegExp(`^${label}( |$)`) }),
    encryption: (label: string) => main.getByRole('radio', { name: new RegExp(`^${label}( |$)`) }),
    definition: main.getByRole('textbox', { name: 'Definition' }).first(),
    roleField: containerTitled(page, 'Permissions'),
    encryptionField: containerTitled(page, 'Encryption'),
    reusePeriod: main.getByRole('textbox', { name: 'Data key reuse period - optional', exact: true }),
    checkDefinition: main.getByRole('button', { name: CHECK_DEFINITION, exact: true }),
    problems: main.getByRole('list', { name: 'Problems in the definition' }),
    create: main.getByRole('button', { name: CREATE, exact: true }),
    save: main.getByRole('button', { name: SAVE, exact: true }),
    alert: main.locator(ALERT),
    tags: tagEditor(containerTitled(page, 'Tags - optional')),
  };
}

/** Chooses the role `arn` (named `name`) in the role choice of S2 or S4. */
export async function chooseRole(page: Page, arn: string, name: string): Promise<void> {
  const f = formScreen(page);
  await chooseOption(f.roleField, arn, name);
  await expect(selectShown(f.roleField), `the role choice shows ${name}`).toContainText(name);
}

/** Chooses the key `arn` in the key choice of S2 or S4, found by `find` (its alias). */
export async function chooseKey(page: Page, arn: string, find: string): Promise<void> {
  const f = formScreen(page);
  await chooseOption(f.encryptionField, arn, find);
}

/** The parts of a tag editor inside `scope` a check acts on. */
export function tagEditor(scope: Locator) {
  return {
    rows: scope.locator(EDITOR_ROWS),
    key: (row: number) => scope.locator(editorInput(row, 1)),
    value: (row: number) => scope.locator(editorInput(row, 2)),
    remove: (row: number) => scope.locator(editorRemove(row)),
    add: scope.getByRole('button', { name: 'Add tag', exact: true }),
  };
}

/** The 1-based row of the tag editor inside `scope` whose key reads `key`. */
export async function tagRow(scope: Locator, key: string): Promise<number> {
  const editor = tagEditor(scope);
  const count = await editor.rows.count();
  for (let row = 1; row <= count; row++) {
    if ((await editor.key(row).inputValue()) === key) return row;
  }
  throw new Error(`the tag editor holds no row with the key ${key}`);
}

// --- S5 ---

/** The parts of S5 a check acts on. */
export function startScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    name: main.getByRole('textbox', { name: 'Name - optional', exact: true }),
    input: main.getByRole('textbox', { name: 'Input' }).first(),
    start: main.getByRole('button', { name: START, exact: true }),
    alert: main.locator(ALERT),
    /** The Express result: the container whose header begins "Execution ". */
    result: main.locator(CONTAINER).filter({ has: page.getByRole('heading', { name: /^Execution / }) }),
  };
}

/** Fills S5's input with `text`, replacing what it held. */
export async function fillInput(page: Page, text: string): Promise<void> {
  await startScreen(page).input.fill(text, ACTION);
}

// --- S6 ---

/** The parts of S6 a check acts on. */
export function executionScreen(page: Page) {
  const main = page.getByRole('main');
  const history = tableTitled(page, 'History');
  return {
    main,
    history,
    stop: main.getByRole('button', { name: STOP, exact: true }),
    redrive: main.getByRole('button', { name: REDRIVE, exact: true }),
    refresh: main.getByRole('button', { name: REFRESH, exact: true }).first(),
    alert: main.locator(ALERT),
    ...pagesOf(history),
  };
}

/** S6's history as shown once read: ID, type, state, time and details of each event. */
export async function historyRows(page: Page): Promise<Record<string, string>[]> {
  const table = executionScreen(page).history;
  await settled(table, 'the history');
  return rowsOf(table);
}

/** Waits up to `boundMs`, with no press of "Refresh", until S6's "Status" reads `status`. */
export async function expectStatus(page: Page, status: string, boundMs = 30_000): Promise<void> {
  await expect
    .poll(() => valueOf(page.getByRole('main'), 'Status'), { message: `"Status" reads "${status}"`, timeout: boundMs })
    .toBe(status);
}
