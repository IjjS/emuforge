// What ECS's request checks share (issue 740, design "The request checks"): the loader of Studio's own ECS modules,
// typed by what the checks call of them, and what the `ecs-*.requests.spec.ts` files arrange their Given with and
// compare with that `ecs.ts` does not have. Nothing here takes a `page`: a request check has no browser.
//
// A value of the emulator's that a check compares (a status, a stop code, an address) is read through the direct
// calls in the run; this file holds none, and a wait ends on what Studio's own functions say of a direct answer.
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';
import { ecs, EcsSeeded, EXECUTION_ROLE, lastPart, STATE_BOUND_MS, STREAM_PREFIX, type Json } from './ecs';

const ECS = 'providers/aws/area/services/ecs';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface StudioCluster {
  name: string;
  arn?: string;
  status: string;
  activeServices?: number;
  runningTasks?: number;
  pendingTasks?: number;
  tags?: StudioTag[];
}

/** A tag as Studio's forms give it and its reads hold it. */
export interface StudioTag {
  key: string;
  value: string;
}

export interface StudioRevisionRow {
  value: string;
  family: string;
  revision: number;
  /** What a revision source's read adds for the option: the CPU, the memory and the network mode. */
  description?: string;
}

/** A source of choices of a field, as far as a check calls it: its read of one page. */
export interface StudioChoices<T> {
  read(e: string, text: string | undefined, token: string | undefined, s: AbortSignal): Promise<{ items: T[]; next?: string }>;
}

export interface StudioRevisionContainer {
  name: string;
  image?: string;
  essential?: boolean;
  logGroup?: string;
}

export interface StudioRevision {
  family: string;
  revision: number;
  status: string;
  networkMode?: string;
  cpu?: string;
  memory?: string;
  executionRoleArn?: string;
  taskRoleArn?: string;
  deregisteredAt?: Date;
  deleteRequestedAt?: Date;
  containers: StudioRevisionContainer[];
  /** The revision as the SDK gave it: what `registerMembersOf` reads. */
  answer: object;
}

export interface StudioTaskContainer {
  name: string;
  exitCode?: number;
}

export interface StudioTask {
  id: string;
  lastStatus?: string;
  definitionArn?: string;
  definition?: { family: string; revision: number };
  group?: string;
  createdAt?: Date;
  startedAt?: Date;
  stoppedAt?: Date;
  stopCode?: string;
  subnet?: string;
  privateIp?: string;
  containers: StudioTaskContainer[];
  tags?: StudioTag[];
}

export interface StudioService {
  name: string;
  status: string;
  desired?: number;
  running?: number;
  definitionArn?: string;
  createdAt?: Date;
  network?: { subnets: string[]; securityGroups: string[]; assignPublicIp?: string };
  deployments: { id: string; rolloutState?: string }[];
  tags?: StudioTag[];
}

export interface StudioNetwork {
  awsvpcConfiguration: { subnets: string[]; securityGroups?: string[]; assignPublicIp: 'ENABLED' | 'DISABLED' };
}

export interface StudioLog {
  group: string;
  stream: string;
}

type Read<K extends string, T> = ({ found: true } & Record<K, T>) | { found: false };

/** The request modules of ECS's screens and the functions of theirs that read an answer. */
export interface Api {
  CLUSTERS_PAGE_SIZE: number;
  DEFINITIONS_PAGE_SIZE: number;
  CHOICES_PAGE_SIZE: number;
  SERVICES_PAGE_SIZE: number;
  STARTER: string;
  listClusters(
    e: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ clusters: StudioCluster[]; nextToken?: string }>;
  getCluster(e: string, name: string, s: AbortSignal): Promise<Read<'cluster', StudioCluster>>;
  createCluster(e: string, name: string, s: AbortSignal, tags?: StudioTag[]): Promise<void>;
  deleteCluster(e: string, name: string, s: AbortSignal): Promise<void>;
  listFamilies(
    e: string,
    prefix: string,
    token: string | undefined,
    s: AbortSignal,
    status?: 'ACTIVE' | 'INACTIVE',
  ): Promise<{ items: string[]; nextToken?: string }>;
  listRevisions(
    e: string,
    family: string,
    status: 'ACTIVE' | 'INACTIVE',
    token: string | undefined,
    s: AbortSignal,
    maxResults?: number,
  ): Promise<{ items: StudioRevisionRow[]; nextToken?: string }>;
  getRevision(e: string, family: string, revision: number, s: AbortSignal): Promise<Read<'revision', StudioRevision>>;
  revisionAction(status: string): 'deregister' | 'delete' | undefined;
  deregisterRevision(e: string, family: string, revision: number, s: AbortSignal): Promise<void>;
  deleteRevisions(
    e: string,
    values: readonly string[],
    s: AbortSignal,
  ): Promise<{ deleted: string[]; failures: { value: string; reason: string }[] }>;
  registerTaskDefinition(
    e: string,
    input: Record<string, unknown>,
    s: AbortSignal,
  ): Promise<{ family: string; revision: number }>;
  registerMembersOf(answer: object): Record<string, unknown>;
  listFamilyChoices(e: string, token: string | undefined, s: AbortSignal): Promise<{ items: string[]; next?: string }>;
  listRevisionChoices(
    e: string,
    family: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ items: StudioRevisionRow[]; next?: string }>;
  listFargateRevisions(
    e: string,
    family: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ items: StudioRevisionRow[]; next?: string }>;
  revisionChoices(e: string | undefined, family: string | undefined): StudioChoices<StudioRevisionRow>;
  fargateRevisionChoices(e: string | undefined, family: string | undefined): StudioChoices<StudioRevisionRow>;
  essentialContainers(
    task: { containers: StudioTaskContainer[] },
    revision: readonly { name: string; essential?: boolean }[] | undefined,
  ): StudioTaskContainer[] | undefined;
  essentialText(essential: boolean | undefined): string;
  runTask(
    e: string,
    request: {
      cluster: string;
      taskDefinition: string;
      count: number;
      launchType: 'FARGATE';
      tags?: StudioTag[];
      networkConfiguration: StudioNetwork;
    },
    s: AbortSignal,
  ): Promise<{ taskIds: string[]; failures: string[] }>;
  getTask(e: string, cluster: string, id: string, s: AbortSignal): Promise<Read<'task', StudioTask>>;
  listTasks(
    e: string,
    cluster: string,
    filters: { desiredStatus: 'RUNNING' | 'STOPPED'; service?: string },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ tasks: StudioTask[]; nextToken?: string }>;
  stopTask(e: string, cluster: string, id: string, s: AbortSignal): Promise<void>;
  definitionOf(arn: string): { family: string; revision: number } | undefined;
  serviceOfGroup(group: string | undefined): string | undefined;
  followsTask(task: { lastStatus?: string } | undefined): boolean;
  needsRevision(task: StudioTask): boolean;
  statusText(status: string | undefined): string;
  lastStatusType(status: string | undefined): string;
  stopOutcomeType(stopCode: string | undefined, essential: readonly { exitCode?: number }[] | undefined): string;
  getContainerLogs(
    e: string,
    definition: string,
    task: string,
    s: AbortSignal,
  ): Promise<{ container: string; log?: StudioLog }[]>;
  getLogLines(
    e: string,
    log: StudioLog,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ lines: { time?: Date; message: string }[]; nextToken?: string }>;
  listServices(
    e: string,
    cluster: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ services: StudioService[]; nextToken?: string }>;
  getService(e: string, cluster: string, name: string, s: AbortSignal): Promise<Read<'service', StudioService>>;
  createService(
    e: string,
    request: {
      cluster: string;
      serviceName: string;
      taskDefinition: string;
      desiredCount: number;
      launchType: 'FARGATE';
      tags?: StudioTag[];
      networkConfiguration: StudioNetwork;
    },
    s: AbortSignal,
  ): Promise<string>;
  updateService(
    e: string,
    cluster: string,
    service: string,
    request: {
      desiredCount: number;
      taskDefinition?: string;
      forceNewDeployment?: true;
      networkConfiguration?: {
        awsvpcConfiguration: { subnets: string[]; securityGroups: string[]; assignPublicIp: 'ENABLED' | 'DISABLED' };
      };
    },
    s: AbortSignal,
  ): Promise<void>;
  deleteService(e: string, cluster: string, service: string, s: AbortSignal): Promise<void>;
  followsService(service: StudioService | undefined): boolean;
  publicIpText(value: string | undefined): string;
}

const MODULES = [
  'api',
  'definition-api',
  'definition-change-api',
  'register-api',
  'register-form',
  'definition-choices',
  'create-service-choices',
  'task-api',
  'run-api',
  'logs-api',
  'service-api',
  'service-change-api',
  'create-service-api',
  'follow',
  'format',
  'task-format',
  'definition-format',
  'service-format',
];

/** Studio's ECS modules, loaded and read as one. */
export async function ecsApi(studio: StudioCode): Promise<Api> {
  const modules = await Promise.all(MODULES.map((name) => studio.load<object>(`${ECS}/${name}.ts`)));
  return Object.assign({}, ...modules) as Api;
}

/** The words of Studio's table of statuses (`format.ts`). */
export const STATUS_WORDS = [
  'Running',
  'Provisioning',
  'Stopped',
  'Active',
  'Draining',
  'Inactive',
  'Delete in progress',
  'In progress',
  'Completed',
];

// ---------------------------------------------------------------------------------------------------------------
// What a check makes and asks directly.
// ---------------------------------------------------------------------------------------------------------------

/** The check's prefix and what it makes under it on the run's emulator. */
export function seeded(ctx: Ctx, tag: string): { port: number; prefix: string; seed: EcsSeeded } {
  const prefix = checkPrefix(ctx, tag);
  return { port: ctx.emulatorPort, prefix, seed: new EcsSeeded(ctx, ctx.emulatorPort, prefix) };
}

/** An ECS action that must answer 200, directly; an `EnvError` otherwise (a Given that does not hold). */
export async function direct(ctx: Ctx, port: number, action: string, input: object): Promise<Json> {
  const answer = await ecs(ctx, port, action, input);
  if (answer.status !== 200) {
    throw new EnvError(
      `direct ${action} answered ${String(answer.status)} ${answer.code ?? ''} ${answer.message ?? ''}`,
    );
  }
  return answer.json;
}

/** A container of a revision a check registers directly. */
export interface GivenContainer {
  name: string;
  essential: boolean;
  /** The words after `sh -c`; `sleep infinity` when left out. */
  script?: string;
  /** The log group it logs to with `awslogs`; none when left out. */
  logGroup?: string;
}

/**
 * A revision of `family` registered directly with the containers given (Fargate, `awsvpc` unless `networkMode` says
 * otherwise); its `family:revision`.
 */
export async function register(
  ctx: Ctx,
  port: number,
  family: string,
  containers: GivenContainer[],
  networkMode: 'awsvpc' | 'bridge' = 'awsvpc',
): Promise<string> {
  const json = await direct(ctx, port, 'RegisterTaskDefinition', {
    family,
    networkMode,
    ...(networkMode === 'awsvpc' ? { requiresCompatibilities: ['FARGATE'], cpu: '256' } : {}),
    memory: '512',
    ...(containers.some((container) => container.logGroup !== undefined) ? { executionRoleArn: EXECUTION_ROLE } : {}),
    containerDefinitions: containers.map((container) => ({
      name: container.name,
      image: 'busybox',
      essential: container.essential,
      command: ['sh', '-c', container.script ?? 'sleep infinity'],
      ...(container.logGroup === undefined
        ? {}
        : {
            logConfiguration: {
              logDriver: 'awslogs',
              options: {
                'awslogs-group': container.logGroup,
                'awslogs-region': 'us-east-1',
                'awslogs-stream-prefix': STREAM_PREFIX,
                'awslogs-create-group': 'true',
              },
            },
          }),
    })),
  });
  return `${family}:${String(json.taskDefinition.revision)}`;
}

/** The task `id` of `cluster` as a direct `DescribeTasks` gives it, whole; an `EnvError` when it gives none. */
export async function taskAnswer(ctx: Ctx, port: number, cluster: string, id: string): Promise<Json> {
  const found = ((await direct(ctx, port, 'DescribeTasks', { cluster, tasks: [id] })).tasks as Json[] | undefined)?.[0];
  if (found === undefined) throw new EnvError(`a direct DescribeTasks gives no task ${id} of ${cluster}`);
  return found;
}

/** A detail of the task's network attachment in a direct answer (`subnetId`, `privateIPv4Address`). */
export function attachmentDetail(task: Json, name: string): string | undefined {
  for (const attachment of (task.attachments as Json[] | undefined) ?? []) {
    for (const detail of (attachment.details as Json[] | undefined) ?? []) {
      if (detail.name === name) return detail.value as string | undefined;
    }
  }
  return undefined;
}

/**
 * Waits, with a bound, until `holds` is true of the last status a direct `DescribeTasks` reports for the task (the
 * caller gives one of Studio's own functions); the task's direct answer then. It follows a request of Studio's, so a bound passed is the check's failure.
 */
export async function taskUntil(
  ctx: Ctx,
  port: number,
  cluster: string,
  id: string,
  what: string,
  holds: (lastStatus: string | undefined) => boolean,
): Promise<Json> {
  const found = await waitFor(STATE_BOUND_MS, async () => {
    const task = await taskAnswer(ctx, port, cluster, id);
    return holds(task.lastStatus as string | undefined) ? task : undefined;
  });
  if (found === undefined) throw new Error(`task ${id} of ${cluster} was not ${what} within the bound`);
  return found;
}

/** The service `name` of `cluster` as a direct `DescribeServices` gives it, whole; `undefined` when it gives none. */
export async function serviceAnswer(ctx: Ctx, port: number, cluster: string, name: string): Promise<Json | undefined> {
  return (
    (await direct(ctx, port, 'DescribeServices', { cluster, services: [name] })).services as Json[] | undefined
  )?.[0];
}

/** The tags of a direct answer's `tags` member, by key (`[{ key, value }]` as ECS gives them). */
export function tagsOf(answer: Json | undefined): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const tag of (answer?.tags as Json[] | undefined) ?? []) tags[tag.key as string] = tag.value as string;
  return tags;
}

/** The tags of one of Studio's reads, by key. */
export function tagsRead(tags: readonly StudioTag[] | undefined): Record<string, string> {
  return Object.fromEntries((tags ?? []).map(({ key, value }) => [key, value]));
}

/** The awsvpc network of a direct `DescribeServices` answer, its lists sorted. */
export function networkOf(service: Json): { subnets: string[]; securityGroups: string[]; assignPublicIp: unknown } {
  const held = (service.networkConfiguration?.awsvpcConfiguration ?? {}) as Json;
  return {
    subnets: [...((held.subnets as string[] | undefined) ?? [])].sort(),
    securityGroups: [...((held.securityGroups as string[] | undefined) ?? [])].sort(),
    assignPublicIp: held.assignPublicIp,
  };
}

/** The revisions of `family` under `status` as a direct `ListTaskDefinitions` gives them, newest first. */
export async function revisionsNewestFirst(ctx: Ctx, port: number, family: string, status: string): Promise<string[]> {
  const found: string[] = [];
  let token: string | undefined;
  for (let page = 0; page < 200; page++) {
    const json = await direct(ctx, port, 'ListTaskDefinitions', {
      familyPrefix: family,
      status,
      sort: 'DESC',
      maxResults: 100,
      ...(token === undefined ? {} : { nextToken: token }),
    });
    found.push(...((json.taskDefinitionArns as string[] | undefined) ?? []).map(lastPart));
    token = json.nextToken as string | undefined;
    if (token === undefined || token === '') break;
  }
  return found.filter((revision) => revision.slice(0, revision.lastIndexOf(':')) === family);
}

/** Whether `date` is an instant: a `Date` of a real time. */
export function isInstant(date: Date | undefined): boolean {
  return date instanceof Date && Number.isFinite(date.getTime());
}

/**
 * A read of Studio's made between two direct reads that gave the same answer, so the two can be compared though
 * other checks of the run make and remove clusters and families on the same emulator: repeated until the direct
 * answer is the same before and after.
 */
export async function readBetween<D, S>(
  what: string,
  directRead: () => Promise<D>,
  read: () => Promise<S>,
): Promise<{ direct: D; studio: S }> {
  const settled = await waitFor(STATE_BOUND_MS, async () => {
    const before = await directRead();
    const studio = await read();
    const after = await directRead();
    return JSON.stringify(before) === JSON.stringify(after) ? { direct: after, studio } : undefined;
  });
  if (settled === undefined) throw new EnvError(`${what}: the emulator's answer kept changing`);
  return settled;
}

/** A failure of Studio's, as a request function rejects with it (`RequestError`'s `failure`). */
export interface StudioFailure {
  kind: string;
  operation: string;
  code?: string;
  message?: string;
}

/** The failure `call` rejects with; the check's failure when it resolves or rejects with no failure of Studio's. */
export async function failureOf(what: string, call: Promise<unknown>): Promise<StudioFailure> {
  let caught: unknown;
  let resolved = false;
  try {
    await call;
    resolved = true;
  } catch (error) {
    caught = error;
  }
  if (resolved) throw new Error(`${what}: the request was not refused`);
  const failure = (caught as { failure?: StudioFailure } | undefined)?.failure;
  if (failure === undefined) throw new Error(`${what}: the call did not reject with a failure of Studio's`);
  return failure;
}

/**
 * The instant of a time member of a direct answer (ECS's JSON gives seconds since the epoch), as the SDK reads it
 * into a `Date`; `undefined` when the answer has none.
 */
export function instantOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 1000);
  if (typeof value === 'string' && value !== '') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}
