// What API Gateway's request checks share (issue 741, design "Where the checks go"): the loaders of Studio's own
// modules of the service, and the direct clients the `apigateway-*.requests.spec.ts` files arrange their Given with
// and compare with. The clients and what is made with them are those the browser checks had in `apigateway.ts`,
// moved here as they were; `apigateway.ts` gives them on to the browser checks. Nothing here takes a `page`, and
// nothing is imported from the support of the browser checks.
//
// The clients are AWS's SDK's, pointed at the run's emulator on loopback, signing with the key the emulator wrote
// for this run and verifying TLS against its `ca.pem`. Everything a check creates, and everything Studio's code
// creates in it, carries the check's prefix and is removed when the check ends.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import {
  APIGateway,
  type Integration as RestIntegration,
  type Resource,
  type RestApi,
  type Stage as RestStage,
  type TestInvokeMethodCommandOutput,
} from '@aws-sdk/client-api-gateway';
import {
  ApiGatewayV2,
  type GetApiResponse,
  type Integration as V2Integration,
  type Route,
  type Stage as V2Stage,
} from '@aws-sdk/client-apigatewayv2';
import { IAM } from '@aws-sdk/client-iam';
import { Lambda, waitUntilFunctionActiveV2 } from '@aws-sdk/client-lambda';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import type { StudioCode } from '../../support/request-check';
import { checkPrefix } from '../../support/service-screens';

const SOURCE = 'providers/aws/area/services/apigateway';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface TokenPage<T> {
  items: T[];
  next?: string;
}

/** A failure as Studio's request layer holds it; the checks read that there is one, and its operation. */
export interface Failure {
  kind: string;
  operation?: string;
  code?: string;
  message?: string;
}

export interface ApiRow {
  id: string;
  name: string;
  kind: 'REST' | 'HTTP' | 'WebSocket';
  description: string | undefined;
  createdDate: Date | undefined;
  endpointTypes: readonly string[];
}

export type NewApi = { name: string; description: string; tags?: Record<string, string> } & (
  | { kind: 'REST'; endpointType: 'EDGE' | 'REGIONAL' | 'PRIVATE'; cloneFrom?: string }
  | { kind: 'HTTP'; defaultStage: 'create' | 'skip' }
);

export interface LambdaFunction {
  name: string;
  arn: string;
}

export interface MethodInput {
  resource: { id: string; path: string };
  method: string;
  authorization: 'NONE' | 'AWS_IAM';
  apiKeyRequired: boolean;
  integration:
    | { kind: 'lambda'; function: LambdaFunction; allow: boolean }
    | { kind: 'http'; address: string; method: string }
    | { kind: 'mock'; body: string };
}

export interface RouteInput {
  key: string;
  authorization: 'NONE' | 'AWS_IAM';
  integration:
    | { kind: 'existing'; id: string }
    | { kind: 'lambda'; function: LambdaFunction; payload: '2.0' | '1.0'; allow: boolean }
    | { kind: 'http'; address: string; method: string };
}

/** What `createMethod` and `createRoute` give. */
export interface Outcome {
  kind: 'created' | 'unchanged' | 'removed' | 'left';
  permissionWarning?: { functionName: string; reason: string };
  failure?: Failure;
}

export interface ApisApi {
  readRestApis(endpoint: string, position: string | undefined, signal: AbortSignal): Promise<TokenPage<ApiRow>>;
  readV2Apis(endpoint: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<ApiRow>>;
}

export interface ApiCreateApi {
  createApi(endpoint: string, input: NewApi, signal: AbortSignal): Promise<{ kind: string; id: string; name: string; stageFailure?: Failure }>;
}

export interface ApiDeleteApi {
  deleteApi(endpoint: string, api: Pick<ApiRow, 'id' | 'kind' | 'name'>, signal: AbortSignal): Promise<void>;
}

export interface RestApiModule {
  readRestApi(endpoint: string, restApiId: string, signal: AbortSignal): Promise<RestApi | null>;
  readRestResource(endpoint: string, restApiId: string, resourceId: string, signal: AbortSignal): Promise<Resource | null>;
  readRestResources(endpoint: string, restApiId: string, position: string | undefined, signal: AbortSignal): Promise<TokenPage<Resource>>;
  readRestStages(endpoint: string, restApiId: string, signal: AbortSignal): Promise<RestStage[]>;
}

export interface RestChangeApi {
  updateRestApi(
    endpoint: string,
    restApiId: string,
    previous: { name: string; description: string },
    fields: { name: string; description: string },
    signal: AbortSignal,
  ): Promise<unknown>;
  createResource(endpoint: string, restApiId: string, parentId: string, pathPart: string, signal: AbortSignal): Promise<Resource>;
  deleteResource(endpoint: string, restApiId: string, resourceId: string, signal: AbortSignal): Promise<unknown>;
  deleteMethod(endpoint: string, restApiId: string, resourceId: string, httpMethod: string, signal: AbortSignal): Promise<unknown>;
}

export interface RestStageApi {
  deployRestApi(endpoint: string, restApiId: string, input: { stageName: string; description: string }, signal: AbortSignal): Promise<void>;
  deleteRestStage(endpoint: string, restApiId: string, stageName: string, signal: AbortSignal): Promise<void>;
}

export interface MethodCreateApi {
  createMethod(endpoint: string, restApiId: string, input: MethodInput, signal: AbortSignal): Promise<Outcome>;
}

export interface TestInput {
  restApiId: string;
  resourceId: string;
  httpMethod: string;
  pathWithQueryString?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface TestApi {
  testInvokeMethod(endpoint: string, input: TestInput, signal: AbortSignal): Promise<TestInvokeMethodCommandOutput>;
}

export interface LambdaApi {
  readPolicy(endpoint: string, functionArn: string, signal: AbortSignal): Promise<unknown[] | null>;
}

export interface PermissionInput {
  FunctionName: string;
  Action: string;
  Principal: string;
  SourceArn: string;
  StatementId: string;
}

export interface Permission {
  permissionInput(apiId: string, functionArn: string): PermissionInput;
  allowApiInvocation(
    endpoint: string,
    apiId: string,
    functionArn: string,
    signal: AbortSignal,
  ): Promise<{ kind: 'given' } | { kind: 'not-given'; reason: string; failure?: Failure }>;
}

export interface V2Api {
  getV2Api(endpoint: string, id: string, signal: AbortSignal): Promise<{ found: true; api: GetApiResponse } | { found: false }>;
  readV2Routes(endpoint: string, id: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<Route>>;
  readV2Integrations(endpoint: string, id: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<V2Integration>>;
  readV2Stages(endpoint: string, id: string, token: string | undefined, signal: AbortSignal): Promise<TokenPage<V2Stage>>;
}

export interface RouteCreateApi {
  createRoute(endpoint: string, apiId: string, input: RouteInput, signal: AbortSignal): Promise<Outcome>;
}

export interface V2RouteChangeApi {
  updateV2Api(endpoint: string, apiId: string, fields: { name: string; description: string }, signal: AbortSignal): Promise<unknown>;
  isIntegrationShared(endpoint: string, apiId: string, routeId: string, integrationId: string, signal: AbortSignal): Promise<boolean>;
  deleteV2Route(
    endpoint: string,
    apiId: string,
    deletion: { routeId: string; integrationId?: string },
    signal: AbortSignal,
  ): Promise<{ integrationId: string; failure: Failure } | undefined>;
}

export interface V2StageApi {
  createV2Stage(
    endpoint: string,
    apiId: string,
    input: { stageName: string; autoDeploy: boolean; description?: string; tags?: Record<string, string> },
    signal: AbortSignal,
  ): Promise<void>;
  deployV2Stage(endpoint: string, apiId: string, stageName: string, signal: AbortSignal): Promise<void>;
  deleteV2Stage(endpoint: string, apiId: string, stageName: string, signal: AbortSignal): Promise<void>;
}

export interface Format {
  apiKindText(protocol: 'REST' | 'HTTP' | 'WEBSOCKET'): string;
  endpointTypeText(type: string): string;
  integrationTypeText(type: string): string;
}

export interface RestFormat {
  orderedResources(resources: readonly Resource[]): { resource: Resource; depth: number }[];
  restIntegration(integration: RestIntegration | undefined): { kind: string; target?: string | undefined; label?: string };
}

export interface V2Format {
  routeIntegrationId(route: Pick<Route, 'Target'>): string | undefined;
  stageInvokeAddress(api: GetApiResponse, stage: V2Stage): string | undefined;
}

export interface TestAvailability {
  testUnavailableReason(integration: RestIntegration | undefined): string | undefined;
}

export const apisApi = (studio: StudioCode) => studio.load<ApisApi>(`${SOURCE}/apis-api.ts`);
export const apiCreateApi = (studio: StudioCode) => studio.load<ApiCreateApi>(`${SOURCE}/api-create-api.ts`);
export const apiDeleteApi = (studio: StudioCode) => studio.load<ApiDeleteApi>(`${SOURCE}/api-delete-api.ts`);
export const restApiModule = (studio: StudioCode) => studio.load<RestApiModule>(`${SOURCE}/rest-api.ts`);
export const restChangeApi = (studio: StudioCode) => studio.load<RestChangeApi>(`${SOURCE}/rest-change-api.ts`);
export const restStageApi = (studio: StudioCode) => studio.load<RestStageApi>(`${SOURCE}/rest-stage-api.ts`);
export const methodCreateApi = (studio: StudioCode) => studio.load<MethodCreateApi>(`${SOURCE}/method-create-api.ts`);
export const testApi = (studio: StudioCode) => studio.load<TestApi>(`${SOURCE}/test-api.ts`);
export const lambdaApi = (studio: StudioCode) => studio.load<LambdaApi>(`${SOURCE}/lambda-api.ts`);

/** The area's source of the functions a method's and a route's form choose from (issue 680: it replaced `readFunctions`). */
export interface FunctionChoices {
  lambdaFunctionChoices(endpoint: string | undefined): {
    read(
      endpoint: string,
      text: string | undefined,
      marker: string | undefined,
      signal: AbortSignal,
    ): Promise<TokenPage<LambdaFunction>>;
  };
}
export const functionChoices = (studio: StudioCode) =>
  studio.load<FunctionChoices>('providers/aws/area/components/lambda-function-choices.ts');
export const permissionOf = (studio: StudioCode) => studio.load<Permission>(`${SOURCE}/permission.ts`);
export const v2Api = (studio: StudioCode) => studio.load<V2Api>(`${SOURCE}/v2-api.ts`);
export const routeCreateApi = (studio: StudioCode) => studio.load<RouteCreateApi>(`${SOURCE}/route-create-api.ts`);
export const v2RouteChangeApi = (studio: StudioCode) => studio.load<V2RouteChangeApi>(`${SOURCE}/v2-route-change-api.ts`);
export const v2StageApi = (studio: StudioCode) => studio.load<V2StageApi>(`${SOURCE}/v2-stage-api.ts`);
export const apigatewayFormat = (studio: StudioCode) => studio.load<Format>(`${SOURCE}/format.ts`);
export const restFormat = (studio: StudioCode) => studio.load<RestFormat>(`${SOURCE}/rest-format.ts`);
export const v2Format = (studio: StudioCode) => studio.load<V2Format>(`${SOURCE}/v2-format.ts`);
export const testAvailability = (studio: StudioCode) => studio.load<TestAvailability>(`${SOURCE}/test-availability.ts`);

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

/** An answer of the SDK without what is the request's own (`$metadata` holds its ID), for comparing two reads. */
export function plain<T extends object>(answer: T): Omit<T, '$metadata'> {
  const { $metadata: _metadata, ...rest } = answer as T & { $metadata?: unknown };
  return rest as Omit<T, '$metadata'>;
}

/** The IDs of every REST API `GetRestApis`, asked directly page after page, lists. */
export async function restApiIds(rest: APIGateway): Promise<string[]> {
  const ids: string[] = [];
  let position: string | undefined;
  do {
    const page = await rest.getRestApis({ limit: 500, ...(position === undefined ? {} : { position }) });
    ids.push(...(page.items ?? []).flatMap((api) => (api.id ? [api.id] : [])));
    position = page.position;
  } while (position !== undefined);
  return ids;
}

/** The IDs of every HTTP and WebSocket API `GetApis`, asked directly page after page, lists. */
export async function v2ApiIds(v2: ApiGatewayV2): Promise<string[]> {
  const ids: string[] = [];
  let token: string | undefined;
  do {
    const page = await v2.getApis({ MaxResults: '100', ...(token === undefined ? {} : { NextToken: token }) });
    ids.push(...(page.Items ?? []).flatMap((api) => (api.ApiId ? [api.ApiId] : [])));
    token = page.NextToken;
  } while (token !== undefined);
  return ids;
}

/** An address on loopback no request of a check reaches: an integration made with it is never called. */
export const UNCALLED_ADDRESS = 'http://127.0.0.1:1/none';

/** An ID no API holds; a check asserts so of the direct lists before it uses it. */
export const NO_SUCH_API = 'nope000000';

// ---------------------------------------------------------------------------------------------------------------
// The direct clients and what a check makes with them.
// ---------------------------------------------------------------------------------------------------------------

export const REGION = 'us-east-1';

/** How long a check waits for the emulator to make a Lambda function ready. */
const FUNCTION_READY_SECONDS = 120;

export type Direct = ReturnType<typeof directClients>;

/**
 * The check's prefix `<p>` and the four direct clients of the emulator on `port`. When the check ends, every REST,
 * HTTP and WebSocket API whose name starts with the prefix is deleted, made directly or by Studio's code, and every
 * function and role the check made, each kind by a disposer of its own.
 */
export function directClients(ctx: Ctx, port: number) {

  const dir = emulatorDir(ctx.home, port);
  const files = readEmulatorFiles(dir);
  if (!files) throw new EnvError('the emulator wrote no keys for this run');
  const ca = readFileSync(path.join(dir, 'ca.pem'));
  const config = {
    endpoint: `https://127.0.0.1:${String(port)}`,
    region: REGION,
    credentials: { accessKeyId: files.accessKeyId, secretAccessKey: files.secretAccessKey },
    requestHandler: { httpsAgent: { ca } },
    maxAttempts: 1,
  };
  const rest = new APIGateway(config);
  const v2 = new ApiGatewayV2(config);
  const lambda = new Lambda(config);
  const iam = new IAM(config);
  // The tag is short and of one length for every check: a name made of `<p>` and a suffix stays inside the 64
  // characters a role's or a function's name may have, and no check's prefix starts another's.
  const prefix = checkPrefix(ctx, `ag${createHash('sha1').update(ctx.id).digest('hex').slice(0, 8)}`);
  const functions: string[] = [];
  const roles: string[] = [];

  // What the check owns is disposed of last registered first, and each on its own: a list or a deletion that fails
  // stops none of the others. So the APIs go first, then the functions, then their roles, and the clients last.
  const logged = (e: unknown) => ctx.log(`cleanup: ${String(e)}`);
  ctx.own({
    dispose: async () => {
      for (const client of [rest, v2, lambda, iam]) client.destroy();
    },
  });
  ctx.own({
    dispose: async () => {
      for (const name of roles) await iam.deleteRole({ RoleName: name }).catch(logged);
    },
  });
  ctx.own({
    dispose: async () => {
      for (const name of functions) await lambda.deleteFunction({ FunctionName: name }).catch(logged);
    },
  });
  ctx.own({
    dispose: async () => {
      for (const api of await v2ApisNamed(v2, prefix)) await v2.deleteApi({ ApiId: api.ApiId }).catch(logged);
    },
  });
  ctx.own({
    dispose: async () => {
      for (const api of await restApisNamed(rest, prefix)) await rest.deleteRestApi({ restApiId: api.id }).catch(logged);
    },
  });

  /**
   * A small Lambda function `<p>-<suffix>` made outside, ready to be invoked; its answer names the function
   * (`answerOf`). Its policy holds no statement.
   */
  async function makeFunction(suffix: string): Promise<{ name: string; arn: string; answer: string }> {
    const name = `${prefix}-${suffix}`;
    const role = await iam.createRole({
      RoleName: name,
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
      }),
    });
    roles.push(name);
    const roleArn = role.Role?.Arn;
    if (!roleArn) throw new Error(`CreateRole gave no ARN for ${name}`);
    const answer = answerOf(name);
    const code = `def handler(event, context):\n    return {"statusCode": 200, "body": ${JSON.stringify(answer)}}\n`;
    functions.push(name);
    const made = await lambda.createFunction({
      FunctionName: name,
      Runtime: 'python3.12',
      Handler: 'index.handler',
      Role: roleArn,
      Code: { ZipFile: storedZip('index.py', code) },
    });
    await waitUntilFunctionActiveV2({ client: lambda, maxWaitTime: FUNCTION_READY_SECONDS }, { FunctionName: name });
    if (!made.FunctionArn) throw new Error(`CreateFunction gave no ARN for ${name}`);
    ctx.log(`made outside: function ${name}`);
    return { name, arn: made.FunctionArn, answer };
  }

  return { port, prefix, rest, v2, lambda, iam, ca, makeFunction };
}

/** The body a function made by `makeFunction` answers with. */
export function answerOf(functionName: string): string {
  return `answer of ${functionName}`;
}

/**
 * The source ARN Studio's permission names for an API and a function: every stage, method and path of the API, in
 * the region and the account of the ARN the emulator gave for the function.
 */
export function sourceArn(apiId: string, functionArn: string): string {
  const [, , , region, account] = functionArn.split(':');
  if (!region || !account) throw new Error(`the function's ARN ${functionArn} names no region and account`);
  return `arn:aws:execute-api:${region}:${account}:${apiId}/*/*/*`;
}

/** The integration URI of a REST Lambda proxy integration to the function `arn`. */
export function lambdaUri(arn: string): string {
  return `arn:aws:apigateway:${REGION}:lambda:path/2015-03-31/functions/${arn}/invocations`;
}

/** Every REST API the emulator holds whose name starts with `prefix`, read through every page. */
export async function restApisNamed(rest: APIGateway, prefix: string) {
  const found: { id: string; name: string }[] = [];
  let position: string | undefined;
  do {
    const page = await rest.getRestApis({ limit: 500, ...(position === undefined ? {} : { position }) });
    for (const api of page.items ?? []) {
      if (api.id && api.name?.startsWith(prefix)) found.push({ id: api.id, name: api.name });
    }
    position = page.position;
  } while (position !== undefined);
  return found;
}

/** Every HTTP and WebSocket API the emulator holds whose name starts with `prefix`, read through every page. */
export async function v2ApisNamed(v2: ApiGatewayV2, prefix: string) {
  const found: { ApiId: string; Name: string }[] = [];
  let token: string | undefined;
  do {
    const page = await v2.getApis({ MaxResults: '100', ...(token === undefined ? {} : { NextToken: token }) });
    for (const api of page.Items ?? []) {
      if (api.ApiId && api.Name?.startsWith(prefix)) found.push({ ApiId: api.ApiId, Name: api.Name });
    }
    token = page.NextToken;
  } while (token !== undefined);
  return found;
}

/**
 * The statements of a function's policy, as the emulator reports them; none when it has no policy. No code of the
 * emulator's is named: for a function `GetFunction` reports, a `GetPolicy` the emulator refuses is "no statement";
 * a `GetPolicy` of a function `GetFunction` does not report throws.
 */
export async function policyStatements(lambda: Lambda, functionName: string): Promise<PolicyStatement[]> {
  await lambda.getFunction({ FunctionName: functionName });
  let answer: { Policy?: string | undefined };
  try {
    answer = await lambda.getPolicy({ FunctionName: functionName });
  } catch (e) {
    if (typeof (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 'number') throw e;
    return [];
  }
  const policy = JSON.parse(answer.Policy ?? '{}') as { Statement?: PolicyStatement[] };
  return policy.Statement ?? [];
}

export interface PolicyStatement {
  Sid?: string;
  Effect?: string;
  Principal?: { Service?: string };
  Action?: string;
  Resource?: string;
  Condition?: Record<string, Record<string, string>>;
}

/** The source ARN of a statement's condition, when the condition is one operator on `AWS:SourceArn`, as Studio reads it. */
export function sourceOf(statement: PolicyStatement): string | undefined {
  const operators = Object.values(statement.Condition ?? {});
  return operators.length === 1 ? operators[0]?.['AWS:SourceArn'] : undefined;
}

/**
 * Whether `statement` lets API Gateway invoke the function for the source ARN of `apiId`: the principal and the
 * action are those `AddPermission` is sent, the source that of the API in the function's region and account.
 */
export function allowsApi(statement: PolicyStatement, apiId: string, functionArn: string): boolean {
  return (
    statement.Principal?.Service === 'apigateway.amazonaws.com' &&
    statement.Action === 'lambda:InvokeFunction' &&
    sourceOf(statement) === sourceArn(apiId, functionArn)
  );
}

/** The root resource's ID of a REST API. */
export async function rootId(rest: APIGateway, apiId: string): Promise<string> {
  const resources = await rest.getResources({ restApiId: apiId, limit: 500 });
  const root = resources.items?.find((resource) => resource.path === '/');
  if (!root?.id) throw new Error(`the REST API ${apiId} reports no root resource`);
  return root.id;
}

/** A REST method with a mock integration answering 200 with `body`, made outside. */
export async function putMockMethod(
  rest: APIGateway,
  apiId: string,
  resourceId: string,
  httpMethod: string,
  body: string,
): Promise<void> {
  const at = { restApiId: apiId, resourceId, httpMethod };
  await rest.putMethod({ ...at, authorizationType: 'NONE' });
  await rest.putIntegration({ ...at, type: 'MOCK', requestTemplates: { 'application/json': '{"statusCode": 200}' } });
  await rest.putMethodResponse({ ...at, statusCode: '200' });
  await rest.putIntegrationResponse({ ...at, statusCode: '200', responseTemplates: { 'application/json': body } });
}

/**
 * A zip archive of one stored (uncompressed) file `name` holding `text`: one local file header, the data, one central
 * directory header and the end record (PKWARE APPNOTE 6.3). The check's own; it shares no code with Studio.
 */
function storedZip(name: string, text: string): Buffer {
  const fileName = Buffer.from(name, 'utf8');
  const data = Buffer.from(text, 'utf8');
  const crc = crc32(data);
  const dosDate = (1 << 5) | 1; // 1980-01-01, so the same input gives the same archive
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(dosDate, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(fileName.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(0x0314, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(dosDate, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(fileName.length, 28);
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + fileName.length, 12);
  end.writeUInt32LE(local.length + fileName.length + data.length, 16);
  return Buffer.concat([local, fileName, data, central, fileName, end]);
}

/** CRC-32 (the polynomial 0xEDB88320 reflected), as a zip archive records it. */
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
