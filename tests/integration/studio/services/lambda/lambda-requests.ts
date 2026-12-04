// What Lambda's request checks share (issue 730, design "Lambda's request checks"): the loaders of Studio's own
// Lambda modules, the wait for a function Studio changed, and the direct calls the `lambda-*.requests.spec.ts` files
// arrange their Given with and compare with. Nothing here takes a `page`: a request check has no browser.
//
// - Loaders: each gives a module of `studio/src/providers/aws/area/services/lambda/` as it is on disk, typed by what
//   the checks call of it. A request function is called with the shapes the screens give it.
// - `refused`: the failure a request function rejected with (`error.failure`).
// - `readSettled`: `readFunction` repeated until Studio's own `isChanging` says the function no longer changes.
// - Direct calls: layers, event source mappings and their sources, the function's log; each straight to the
//   emulator. A value of the emulator's that a check compares (a code, a state, a marker) is read through these in
//   the run; this file holds none.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import { EnvError, expect, type Ctx } from '../../support/check';
import {
  directDynamoDb,
  directIam,
  directLogs,
  directSqs,
  shown,
  type DirectAnswer,
} from '../../support/aws-clients-general';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';
import {
  kinesisDirect,
  lambdaDirect,
  LambdaSeeded,
  SETTLE_BOUND_MS,
  shownDirect,
  storedZip,
  type Direct,
} from './lambda';

const LAMBDA = 'providers/aws/area/services/lambda';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

/** A failure of a request as Studio's code carries it (`error.failure`). */
export interface Failure {
  kind: string;
  operation?: string;
  code?: string;
  message?: string;
}

export interface StudioSummary {
  name: string;
  description?: string;
  runtime?: string;
  lastModified?: Date | string;
}

export type StudioUrl =
  { kind: 'url'; url: string } | { kind: 'none' } | { kind: 'not-implemented' } | { kind: 'not-read' };

export interface StudioFunction extends StudioSummary {
  arn?: string;
  handler?: string;
  logGroup?: string;
  architectures?: string[];
  memorySize?: number;
  ephemeralStorage?: number;
  kmsKeyArn?: string;
  subnetIds?: string[];
  securityGroupIds?: string[];
  vpcId?: string;
  timeout?: number;
  role?: string;
  codeSize?: number;
  codeSha256?: string;
  environment: { key: string; value: string }[];
  state?: string;
  lastUpdateStatus?: string;
  url: StudioUrl;
}

export type StudioRead = { found: true; function: StudioFunction } | { found: false };

export interface StudioCreatedRole {
  functionName: string;
  name: string;
  arn: string;
  policyAttached: boolean;
}

export type StudioRole = { kind: 'default'; created?: StudioCreatedRole } | { kind: 'existing'; arn: string };
export type StudioFunctionCode = { kind: 'starter' } | { kind: 'zip'; bytes: Uint8Array; handler: string };

export interface StudioConfigurationChange {
  runtime?: string;
  handler?: string;
  description?: string;
  memorySize?: number;
  timeout?: number;
  ephemeralStorage?: number;
  role?: string;
  /** The key's ARN; `''` for "Default key". */
  kmsKeyArn?: string;
  vpcConfig?: { subnetIds: readonly string[]; securityGroupIds: readonly string[] };
  variables?: { key: string; value: string }[];
  layers?: string[];
}

/** What the create form gives `createFunction`; the optional members are the fields issue 680 added (F1). */
export interface StudioCreateRequest {
  name: string;
  runtime: string;
  architecture: string;
  role: StudioRole;
  code: StudioFunctionCode;
  description?: string;
  memory?: number;
  ephemeralStorage?: number;
  variables?: { key: string; value: string }[];
  kmsKeyArn?: string;
  vpcConfig?: { subnetIds: string[]; securityGroupIds: string[] };
  tags?: Record<string, string>;
}

export interface Api {
  BASIC_EXECUTION_POLICY: string;
  SERVICE_ROLE_PATH: string;
  listFunctions(
    endpoint: string,
    request: { pageSize: number; marker?: string; filter?: string },
    signal: AbortSignal,
  ): Promise<{ functions: StudioSummary[]; nextMarker?: string }>;
  readFunction(endpoint: string, name: string, signal: AbortSignal): Promise<StudioRead>;
  createFunction(
    endpoint: string,
    request: StudioCreateRequest,
    signal: AbortSignal,
  ): Promise<{ name: string; roleName?: string }>;
  deleteFunctions(
    endpoint: string,
    names: readonly string[],
    signal: AbortSignal,
  ): Promise<{ deleted: string[]; failed: { name: string; failure: Failure }[]; interrupted?: unknown }>;
  invoke(
    endpoint: string,
    name: string,
    eventText: string,
    signal: AbortSignal,
    qualifier?: string,
  ): Promise<{ payload: string; log: string; functionError?: string }>;
  updateFunctionCode(
    endpoint: string,
    name: string,
    zipFile: Uint8Array,
    signal: AbortSignal,
    architecture?: 'x86_64' | 'arm64',
  ): Promise<void>;
  listFunctionTags(endpoint: string, arn: string, signal: AbortSignal): Promise<{ key: string; value: string }[]>;
  readFunctionLayers(endpoint: string, name: string, signal: AbortSignal): Promise<string[]>;
  updateFunctionConfiguration(
    endpoint: string,
    name: string,
    change: StudioConfigurationChange,
    signal: AbortSignal,
  ): Promise<void>;
  createFunctionUrl(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
  deleteFunctionUrl(endpoint: string, name: string, signal: AbortSignal): Promise<void>;
  isFunctionNotFound(failure: Failure): boolean;
}

export interface StudioAlias {
  name: string;
  version: string;
  /** Present only when the emulator gives a non-empty one. */
  description?: string;
}

export type ReleaseChange =
  | { operation: 'PublishVersion' }
  | { operation: 'CreateAlias' | 'UpdateAlias'; alias: StudioAlias; previous?: StudioAlias }
  | { operation: 'DeleteAlias'; name: string };

export interface VersionApi {
  listVersions(
    endpoint: string,
    name: string,
    signal: AbortSignal,
  ): Promise<{ version: string; description?: string }[]>;
  listAliases(endpoint: string, name: string, signal: AbortSignal): Promise<StudioAlias[]>;
  changeRelease(
    endpoint: string,
    name: string,
    change: ReleaseChange,
    signal: AbortSignal,
  ): Promise<{ operation: string; version?: string; alias?: StudioAlias; name?: string }>;
}

export interface LayerApi {
  listLayers(
    endpoint: string,
    marker: string | undefined,
    signal: AbortSignal,
  ): Promise<{ items: { name: string; latestVersion: number | undefined }[]; nextMarker: string | undefined }>;
  listLayerVersions(
    endpoint: string,
    name: string,
    marker: string | undefined,
    signal: AbortSignal,
  ): Promise<{ items: { version: number; arn: string }[]; nextMarker: string | undefined }>;
  /** The layers as "Add a layer" reads them (issue 680, F6): each with its ARN and its latest version's description. */
  listLayerDetails(
    endpoint: string,
    marker: string | undefined,
    signal: AbortSignal,
  ): Promise<{
    items: { name: string; latestVersion: number | undefined; arn: string | undefined; description?: string }[];
    nextMarker: string | undefined;
  }>;
  /** A layer's versions as the versions list reads them (issue 680, F9). */
  listLayerVersionDetails(
    endpoint: string,
    name: string,
    marker: string | undefined,
    signal: AbortSignal,
  ): Promise<{
    items: { version: number; arn: string; description?: string; runtimes?: string[]; architectures?: string[] }[];
    nextMarker: string | undefined;
  }>;
  publishLayerVersion(
    endpoint: string,
    name: string,
    zip: Uint8Array,
    signal: AbortSignal,
    compatibility?: { description: string; runtimes: string[]; architectures: string[] },
  ): Promise<{ name: string; version: number }>;
}

export interface StudioMapping {
  uuid: string;
  sourceArn: string | undefined;
  state: string | undefined;
  lastProcessingResult: string | undefined;
}

export type EventSourceChange =
  | { operation: 'CreateEventSourceMapping'; sourceArn: string; startingPosition?: 'LATEST' | 'TRIM_HORIZON' }
  | { operation: 'UpdateEventSourceMapping'; mapping: StudioMapping; enabled: boolean }
  | { operation: 'DeleteEventSourceMapping'; mapping: StudioMapping };

export interface EventSourceApi {
  listEventSources(endpoint: string, name: string, signal: AbortSignal): Promise<StudioMapping[]>;
  changeEventSource(endpoint: string, name: string, change: EventSourceChange, signal: AbortSignal): Promise<void>;
}

export interface StudioLogEvent {
  eventId?: string;
  timestamp?: number;
  message?: string;
}

export interface MonitorApi {
  LOG_PAGE_SIZE: number;
  defaultLogGroup(name: string): string;
  readLogPage(
    endpoint: string,
    group: string,
    nextToken: string | undefined,
    signal: AbortSignal,
  ): Promise<{ kind: 'events'; events: StudioLogEvent[]; next: string | undefined } | { kind: 'missing-group' }>;
  readMetricTotal(
    endpoint: string,
    name: string,
    metric: 'Invocations' | 'Errors',
    window: { start: Date; end: Date },
    signal: AbortSignal,
  ): Promise<number | null>;
}

export interface Readings {
  isChanging(read: StudioRead | undefined): boolean;
  functionStatus(fn: StudioFunction): { type: string; text: string; reason?: string } | undefined;
  RUNTIMES: readonly { label: string; value: string; language?: string; hasStarterCode?: boolean }[];
  offeredRuntime(runtime: string | undefined): { label: string; value: string; language?: string } | undefined;
  runtimeOptions(current?: string): { label: string; value: string }[];
  runtimeText(runtime: string | undefined): string;
}

export const lambdaApi = (studio: StudioCode) => studio.load<Api>(`${LAMBDA}/api.ts`);
export const versionApi = (studio: StudioCode) => studio.load<VersionApi>(`${LAMBDA}/version-api.ts`);
export const layerApi = (studio: StudioCode) => studio.load<LayerApi>(`${LAMBDA}/layer-api.ts`);
export const eventSourceApi = (studio: StudioCode) => studio.load<EventSourceApi>(`${LAMBDA}/event-source-api.ts`);
export const monitorApi = (studio: StudioCode) => studio.load<MonitorApi>(`${LAMBDA}/monitor-api.ts`);

/** A field's choices as the area reads them: one page from `token`, and the option a choice becomes. */
export interface StudioChoices<T> {
  read(
    endpoint: string,
    text: string | undefined,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<{ items: T[]; next?: string }>;
  optionOf(choice: T): { value: string; label: string; description?: string };
}

/** Every option of `source`, read page after page to its end, as a field opened and read to its end holds them. */
export async function optionsToEnd<T>(
  studio: StudioCode,
  source: StudioChoices<T>,
): Promise<{ value: string; label: string; description?: string }[]> {
  const options: { value: string; label: string; description?: string }[] = [];
  let token: string | undefined;
  for (let pages = 0; pages < 1000; pages++) {
    const page = await source.read(studio.endpoint, undefined, token, studio.signal);
    options.push(...page.items.map((item) => source.optionOf(item)));
    if (page.next === undefined) return options;
    token = page.next;
  }
  throw new Error('a choice source gave more than 1000 pages');
}

/**
 * The role source of the create form's "Existing role" (`components/role-choice.tsx`): the area's role choices
 * narrowed to the roles that trust `principal`.
 */
export async function roleSource(studio: StudioCode, principal: string): Promise<StudioChoices<unknown>> {
  const choices = await studio.load<{
    roleChoices(endpoint: string | undefined, describe: undefined, principal: string): StudioChoices<unknown>;
  }>('providers/aws/area/components/role-choices.ts');
  return choices.roleChoices(studio.endpoint, undefined, principal);
}

/** The sources of the "Add event source" dialog's "Table" and "Stream" fields (`event-source-choices.ts`). */
export async function eventSourceChoices(studio: StudioCode) {
  const choices = await studio.load<{
    tableStreamChoices(endpoint: string | undefined): StudioChoices<unknown>;
    kinesisStreamChoices(endpoint: string | undefined): StudioChoices<unknown>;
  }>(`${LAMBDA}/event-source-choices.ts`);
  return { tables: choices.tableStreamChoices(studio.endpoint), streams: choices.kinesisStreamChoices(studio.endpoint) };
}

/** The readings of an answer that Studio makes outside its request functions (requirement, table 2). */
export async function readings(studio: StudioCode): Promise<Readings> {
  const queries = await studio.load<Pick<Readings, 'isChanging'>>(`${LAMBDA}/queries.ts`);
  const status = await studio.load<Pick<Readings, 'functionStatus'>>(`${LAMBDA}/components/function-status.ts`);
  const runtimes = await studio.load<Pick<Readings, 'RUNTIMES' | 'offeredRuntime' | 'runtimeOptions'>>(
    `${LAMBDA}/runtimes.ts`,
  );
  const format = await studio.load<Pick<Readings, 'runtimeText'>>(`${LAMBDA}/format.ts`);
  return {
    isChanging: queries.isChanging,
    functionStatus: status.functionStatus,
    RUNTIMES: runtimes.RUNTIMES,
    offeredRuntime: runtimes.offeredRuntime,
    runtimeOptions: runtimes.runtimeOptions,
    runtimeText: format.runtimeText,
  };
}

/** What a request function rejected with: the error and its `failure`. Fails the check when it resolved. */
export async function refused<E extends { failure: Failure } = { failure: Failure }>(
  what: string,
  call: Promise<unknown>,
): Promise<E> {
  let error: unknown;
  let resolved = false;
  try {
    await call;
    resolved = true;
  } catch (e) {
    error = e;
  }
  expect(resolved, `${what} rejects`).toBe(false);
  const failure = (error as { failure?: unknown } | null)?.failure;
  expect(typeof failure === 'object' && failure !== null, `${what} rejects with a failure: ${String(error)}`).toBe(
    true,
  );
  return error as E;
}

/**
 * `readFunction` of `name` repeated until Studio's own `isChanging` says the function no longer changes, for at most
 * `SETTLE_BOUND_MS`. Returns that read; a function still changing when the bound runs out fails the check.
 */
export async function readSettled(studio: StudioCode, api: Api, reads: Readings, name: string): Promise<StudioRead> {
  let last: StudioRead = { found: false };
  const settled = await waitFor(SETTLE_BOUND_MS, async () => {
    last = await api.readFunction(studio.endpoint, name, studio.signal);
    return reads.isChanging(last) ? undefined : true;
  });
  expect(settled, `readFunction of ${name} no longer changes, as Studio reads it: ${JSON.stringify(last)}`).toBe(true);
  return last;
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes directly.
// ---------------------------------------------------------------------------------------------------------------

/** The check's prefix and what it makes under it on the run's emulator. */
export function seeded(ctx: Ctx, tag: string): { port: number; prefix: string; seed: LambdaSeeded } {
  const prefix = checkPrefix(ctx, tag);
  return { port: ctx.emulatorPort, prefix, seed: new LambdaSeeded(ctx, ctx.emulatorPort, prefix) };
}

/** The body of a direct answer of a Given; an `EnvError` when it was refused or did not arrive. */
function given(ctx: Ctx, answer: Direct | DirectAnswer, what: string): string {
  if ('error' in answer || answer.status < 200 || answer.status >= 300) {
    const said = 'error' in answer ? `error ${answer.error}` : `status ${String(answer.status)} ${answer.body}`;
    throw new EnvError(`${what} answered ${said}`);
  }
  ctx.log(`${what}: status ${String(answer.status)}`);
  return answer.body;
}

/** The body of a direct read a check compares with; fails the check when it was refused. */
function read(answer: Direct | DirectAnswer, what: string): string {
  expect(
    'error' in answer ? answer.error : answer.status,
    `${what}: ${'error' in answer ? answer.error : answer.body}`,
  ).toBe(200);
  return 'error' in answer ? '' : answer.body;
}

/** The code of the emulator's refusal of a direct request, read now: a check holds no code of the emulator's. */
export function refusalCode(answer: Direct, what: string): string {
  expect('error' in answer ? answer.error : 'answered', `${what}: ${shownDirect(answer)}`).toBe('answered');
  if ('error' in answer) return '';
  expect(answer.status, `${what} is refused: ${answer.body}`).toBeGreaterThanOrEqual(400);
  expect(answer.errorType, `${what} carries a code: ${answer.body}`).toBeTruthy();
  return answer.errorType ?? '';
}

/** A Python function's archive of one file `handler.py`; its handler is `PY_HANDLER`. */
export const PY_HANDLER = 'handler.handler';
export const PY_RUNTIME = 'python3.12';
export const pyZip = (text: string): Buffer => storedZip('handler.py', text);

/** A Node.js function's archive of one file `handler.mjs`; its handler is `NODE_HANDLER`. */
export const NODE_HANDLER = 'handler.handler';
export const NODE_RUNTIME = 'nodejs22.x';
export const nodeZip = (text: string): Buffer => storedZip('handler.mjs', text);

/** Code that writes `line` to its log and answers with the event it got. */
export const echoPython = (line: string) =>
  pyZip(`def handler(event, context):\n    print(${JSON.stringify(line)})\n    return event\n`);
export const echoNode = (line: string) =>
  nodeZip(`export const handler = async (event) => {\n  console.log(${JSON.stringify(line)});\n  return event;\n};\n`);

/** Code that answers `{ marker }`, so an invoke tells which code ran. */
export const markerPython = (marker: string) =>
  pyZip(`def handler(event, context):\n    return {"marker": ${JSON.stringify(marker)}}\n`);
export const markerNode = (marker: string) =>
  nodeZip(`export const handler = async () => ({ marker: ${JSON.stringify(marker)} });\n`);

// ---------------------------------------------------------------------------------------------------------------
// Layers.
// ---------------------------------------------------------------------------------------------------------------

const LAYERS = ['2018-10-31', 'layers'];

export interface DirectLayerVersion {
  LayerVersionArn: string;
  Version: number;
}

export interface DirectLayersPage {
  layers: { name: string; latestVersion: number | undefined }[];
  nextMarker: string | null;
}

/** The direct layer calls of one check; the versions it publishes, and those of `owned` names, go when it ends. */
export function layers(ctx: Ctx, port: number) {
  const names = new Set<string>();
  const marked = (marker?: string): Record<string, string> => (marker === undefined ? {} : { Marker: marker });
  /** One direct `ListLayers`, asked as Studio asks it: with no `MaxItems`, and `Marker` when given. */
  async function page(marker?: string): Promise<DirectLayersPage> {
    const body = JSON.parse(
      read(await lambdaDirect(ctx, port, 'GET', LAYERS, marked(marker)), 'direct ListLayers'),
    ) as {
      Layers?: { LayerName: string; LatestMatchingVersion?: { Version?: number } }[];
      NextMarker?: string;
    };
    return {
      layers: (body.Layers ?? []).map((layer) => ({
        name: layer.LayerName,
        latestVersion: layer.LatestMatchingVersion?.Version,
      })),
      nextMarker: body.NextMarker || null,
    };
  }
  /** One direct `ListLayerVersions name`, asked as Studio asks it. */
  async function versionsPage(
    name: string,
    marker?: string,
  ): Promise<{ versions: DirectLayerVersion[]; nextMarker: string | null }> {
    const body = JSON.parse(
      read(
        await lambdaDirect(ctx, port, 'GET', [...LAYERS, name, 'versions'], marked(marker)),
        `direct ListLayerVersions ${name}`,
      ),
    ) as { LayerVersions?: DirectLayerVersion[]; NextMarker?: string };
    return { versions: body.LayerVersions ?? [], nextMarker: body.NextMarker || null };
  }
  async function allVersions(name: string): Promise<DirectLayerVersion[]> {
    const all: DirectLayerVersion[] = [];
    let marker: string | undefined;
    for (let pages = 0; pages < 1000; pages++) {
      const next = await versionsPage(name, marker);
      all.push(...next.versions);
      if (next.nextMarker === null) return all;
      marker = next.nextMarker;
    }
    throw new Error(`direct ListLayerVersions ${name}: more than 1000 pages`);
  }
  ctx.own({
    async dispose() {
      for (const name of names) {
        try {
          for (const version of await allVersions(name)) {
            const gone = await lambdaDirect(ctx, port, 'DELETE', [
              ...LAYERS,
              name,
              'versions',
              String(version.Version),
            ]);
            if ('error' in gone || gone.status >= 300) {
              ctx.log(`cleanup DeleteLayerVersion ${name} ${String(version.Version)}: ${shownDirect(gone)}`);
            }
          }
        } catch (e) {
          ctx.log(`cleanup of the layer ${name} failed: ${(e as Error).message}`);
        }
      }
    },
  });
  return {
    page,
    versionsPage,
    allVersions,
    /** Names a layer Studio will publish, so its versions go when the check ends. */
    owned(name: string): string {
      names.add(name);
      return name;
    },
    /** A direct `PublishLayerVersion name` of an archive holding `text`. */
    async publish(name: string, text: string): Promise<DirectLayerVersion> {
      names.add(name);
      const answer = await lambdaDirect(
        ctx,
        port,
        'POST',
        [...LAYERS, name, 'versions'],
        {},
        { Content: { ZipFile: layerZip(text).toString('base64') } },
      );
      if ('error' in answer || answer.status !== 201) {
        throw new EnvError(`direct PublishLayerVersion ${name} answered ${shownDirect(answer)}`);
      }
      return JSON.parse(answer.body) as DirectLayerVersion;
    },
  };
}

/** A layer's archive: one Python module holding `text`. */
export const layerZip = (text: string): Buffer =>
  storedZip('python/check_marker.py', `value = ${JSON.stringify(text)}\n`);

// ---------------------------------------------------------------------------------------------------------------
// Event source mappings and their sources.
// ---------------------------------------------------------------------------------------------------------------

export interface DirectMapping {
  UUID: string;
  EventSourceArn: string;
  State: string;
  [field: string]: unknown;
}

const MAPPINGS = ['2015-03-31', 'event-source-mappings'];

/** How long a mapping may take to come to a state, or to go. */
export const MAPPING_BOUND_MS = 30_000;

const READ_ACTIONS = [
  'sqs:ReceiveMessage',
  'sqs:DeleteMessage',
  'sqs:GetQueueAttributes',
  'dynamodb:DescribeStream',
  'dynamodb:GetRecords',
  'dynamodb:GetShardIterator',
  'dynamodb:ListStreams',
  'kinesis:DescribeStream',
  'kinesis:DescribeStreamSummary',
  'kinesis:GetRecords',
  'kinesis:GetShardIterator',
  'kinesis:ListShards',
  'kinesis:ListStreams',
  'kinesis:SubscribeToShard',
];

/**
 * The sources of one check and the direct mapping calls. Everything made here goes when the check ends: the
 * mappings of the functions named with `ownMappingsOf` first, then the sources.
 */
export function eventSources(ctx: Ctx, port: number, seed: LambdaSeeded) {
  const json = (body: string) => JSON.parse(body || '{}');
  const sqs = async (action: string, input: object) =>
    json(given(ctx, await directSqs(ctx, port, action, input), `direct ${action}`));
  const dynamoDb = async (action: string, input: object) =>
    json(given(ctx, await directDynamoDb(ctx, port, action, input), `direct ${action}`));
  const kinesis = async (action: string, input: object) =>
    json(given(ctx, await kinesisDirect(ctx, port, action, input), `direct ${action}`));

  /** The mappings a direct `ListEventSourceMappings` reports for the function `name`. */
  async function mappings(name: string): Promise<DirectMapping[]> {
    const answer = await lambdaDirect(ctx, port, 'GET', [...MAPPINGS, ''], { FunctionName: name });
    const body = JSON.parse(read(answer, `direct ListEventSourceMappings ${name}`)) as {
      EventSourceMappings?: DirectMapping[];
    };
    return body.EventSourceMappings ?? [];
  }
  /** A direct `GetEventSourceMapping uuid`; `null` when the emulator holds none (a refusal). */
  async function mapping(uuid: string): Promise<DirectMapping | null> {
    const answer = await lambdaDirect(ctx, port, 'GET', [...MAPPINGS, uuid]);
    if ('error' in answer) throw new Error(`direct GetEventSourceMapping ${uuid}: ${answer.error}`);
    return answer.status === 200 ? (JSON.parse(answer.body) as DirectMapping) : null;
  }
  /** Waits until the direct read of `uuid` gives a `State` that `settled` accepts; returns it, or the last read. */
  async function stateOf(uuid: string, settled: (state: string) => boolean): Promise<string | null> {
    let last: string | null = null;
    await waitFor(MAPPING_BOUND_MS, async () => {
      last = (await mapping(uuid))?.State ?? null;
      return last !== null && settled(last) ? true : undefined;
    });
    ctx.log(`direct GetEventSourceMapping ${uuid}: State ${String(last)}`);
    return last;
  }
  /** Waits until a direct `ListEventSourceMappings` of the function gives `count` mappings; returns the last list. */
  async function mappingsCount(name: string, count: number): Promise<DirectMapping[]> {
    let last: DirectMapping[] = [];
    await waitFor(MAPPING_BOUND_MS, async () => {
      last = await mappings(name);
      return last.length === count ? true : undefined;
    });
    return last;
  }

  return {
    mappings,
    mapping,
    stateOf,
    mappingsCount,
    /** A queue named `name`; returns its ARN. */
    async queue(name: string): Promise<string> {
      const url = (await sqs('CreateQueue', { QueueName: name })).QueueUrl as string;
      ctx.own({ dispose: async () => void (await directSqs(ctx, port, 'DeleteQueue', { QueueUrl: url })) });
      return (await sqs('GetQueueAttributes', { QueueUrl: url, AttributeNames: ['QueueArn'] })).Attributes
        .QueueArn as string;
    },
    /** A table named `name` with a stream; returns the stream's ARN. */
    async tableStream(name: string): Promise<string> {
      await dynamoDb('CreateTable', {
        TableName: name,
        KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
        AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
        BillingMode: 'PAY_PER_REQUEST',
        StreamSpecification: { StreamEnabled: true, StreamViewType: 'NEW_IMAGE' },
      });
      ctx.own({ dispose: async () => void (await directDynamoDb(ctx, port, 'DeleteTable', { TableName: name })) });
      return (await dynamoDb('DescribeTable', { TableName: name })).Table.LatestStreamArn as string;
    },
    /** A table named `name` with no stream. */
    async tableWithoutStream(name: string): Promise<void> {
      await dynamoDb('CreateTable', {
        TableName: name,
        KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
        AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
        BillingMode: 'PAY_PER_REQUEST',
      });
      ctx.own({ dispose: async () => void (await directDynamoDb(ctx, port, 'DeleteTable', { TableName: name })) });
    },
    /** A Kinesis stream named `name`; returns its ARN. */
    async kinesisStream(name: string): Promise<string> {
      await kinesis('CreateStream', { StreamName: name, ShardCount: 1 });
      ctx.own({ dispose: async () => void (await kinesisDirect(ctx, port, 'DeleteStream', { StreamName: name })) });
      return (await kinesis('DescribeStreamSummary', { StreamName: name })).StreamDescriptionSummary
        .StreamARN as string;
    },
    /** A role named `name` that may read every kind of source; returns its ARN. */
    async readerRole(name: string): Promise<string> {
      const arn = await seed.role(name);
      const policy = { RoleName: name, PolicyName: 'read-sources' };
      const document = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: READ_ACTIONS, Resource: '*' }] };
      given(
        ctx,
        await directIam(ctx, port, 'PutRolePolicy', { ...policy, PolicyDocument: JSON.stringify(document) }),
        `direct PutRolePolicy ${name}`,
      );
      ctx.own({
        async dispose() {
          ctx.log(`cleanup DeleteRolePolicy ${name}: ${shown(await directIam(ctx, port, 'DeleteRolePolicy', policy))}`);
        },
      });
      return arn;
    },
    /** The mappings of the function `name`, whoever made them, are deleted when the check ends, before its sources. */
    ownMappingsOf(name: string): void {
      ctx.own({
        async dispose() {
          for (const row of await mappings(name)) {
            const gone = await lambdaDirect(ctx, port, 'DELETE', [...MAPPINGS, row.UUID]);
            ctx.log(`cleanup DeleteEventSourceMapping ${row.UUID}: ${shownDirect(gone)}`);
          }
          const left = await mappingsCount(name, 0);
          if (left.length > 0) ctx.log(`cleanup: ${String(left.length)} mapping(s) of ${name} are still listed`);
        },
      });
    },
    /** A direct `CreateEventSourceMapping` of `sourceArn` for the function `name`: the answer, with its `State`. */
    async connect(name: string, sourceArn: string): Promise<DirectMapping> {
      const answer = await lambdaDirect(
        ctx,
        port,
        'POST',
        [...MAPPINGS, ''],
        {},
        { FunctionName: name, EventSourceArn: sourceArn },
      );
      return JSON.parse(given(ctx, answer, `direct CreateEventSourceMapping ${name}`)) as DirectMapping;
    },
    /** A direct `UpdateEventSourceMapping uuid` with `Enabled`: the answer, with its `State`. */
    async enable(uuid: string, enabled: boolean): Promise<DirectMapping> {
      const answer = await lambdaDirect(ctx, port, 'PUT', [...MAPPINGS, uuid], {}, { Enabled: enabled });
      return JSON.parse(given(ctx, answer, `direct UpdateEventSourceMapping ${uuid}`)) as DirectMapping;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The function's log.
// ---------------------------------------------------------------------------------------------------------------

export interface DirectLogEvent {
  eventId: string;
  timestamp: number;
  message: string;
}

/** How long the emulator may take to report what an invoke wrote (its log, its metrics). */
export const REPORT_BOUND_MS = 30_000;

/** The direct log calls of one check. */
export function logs(ctx: Ctx, port: number) {
  /** One direct `FilterLogEvents` of `group` with `limit` and `nextToken` when given; `null` when it is refused. */
  async function page(
    group: string,
    limit: number,
    nextToken?: string,
  ): Promise<{ events: DirectLogEvent[]; nextToken: string | null } | null> {
    const answer = await directLogs(ctx, port, 'FilterLogEvents', { logGroupName: group, limit, nextToken });
    if ('error' in answer) throw new Error(`direct FilterLogEvents ${group}: ${answer.error}`);
    if (answer.status !== 200) return null;
    const body = JSON.parse(answer.body) as { events?: DirectLogEvent[]; nextToken?: string };
    return { events: body.events ?? [], nextToken: body.nextToken || null };
  }
  /** Every event of `group`, page after page of `limit`; `[]` while the emulator holds no such group. */
  async function all(group: string, limit: number): Promise<DirectLogEvent[]> {
    const events: DirectLogEvent[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < 1000; pages++) {
      const next = await page(group, limit, token);
      if (next === null) return events;
      events.push(...next.events);
      if (next.nextToken === null) return events;
      token = next.nextToken;
    }
    throw new Error(`direct FilterLogEvents ${group}: more than 1000 pages`);
  }
  return {
    page,
    all,
    /** The group goes when the check ends, if the emulator made it. */
    own(group: string): void {
      ctx.own({
        async dispose() {
          ctx.log(
            `cleanup DeleteLogGroup ${group}: ${shown(await directLogs(ctx, port, 'DeleteLogGroup', { logGroupName: group }))}`,
          );
        },
      });
    },
    /** Waits until the emulator, asked directly, reports `count` events of `group` whose message holds `text`. */
    async reported(group: string, limit: number, text: string, count: number): Promise<number> {
      let last = 0;
      await waitFor(REPORT_BOUND_MS, async () => {
        last = (await all(group, limit)).filter((event) => event.message.includes(text)).length;
        return last === count ? true : undefined;
      });
      ctx.log(`direct FilterLogEvents ${group}: ${String(last)} event(s) holding "${text}"`);
      return last;
    },
  };
}
