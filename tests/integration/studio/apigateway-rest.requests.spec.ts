// Request checks of API Gateway's list of APIs and of its REST APIs (issue 741, test-criteria/apigateway.md, "Request
// scenarios of API Gateway", the file of `apis-api.ts`, `api-create-api.ts`, `api-delete-api.ts`, `rest-api.ts`,
// `rest-change-api.ts`, `rest-stage-api.ts`, `method-create-api.ts`, `test-api.ts`, `lambda-api.ts` and
// `permission.ts`; readings AG1 to AG8, AG11). Each check names what it makes with its own prefix and removes it when
// it ends (`directClients`). What a line compares is read from the emulator in the run with the direct clients;
// Studio's page size is read from the request Studio's code sent (`support/sent-bodies.ts`), no module exports it.
//
// Ids: `studio.apigateway-request-list-apis`, `studio.apigateway-request-list-apis-pages`,
// `studio.apigateway-request-create-and-delete-apis`, `studio.apigateway-request-read-a-rest-api`,
// `studio.apigateway-request-change-a-rest-api`, `studio.apigateway-request-create-methods`,
// `studio.apigateway-request-lambda-permission`, `studio.apigateway-request-deploy-and-test`.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { sentBodies, sentQueryNumber } from './support/sent-bodies';
import {
  allowsApi,
  apiCreateApi,
  apiDeleteApi,
  apigatewayFormat,
  apisApi,
  directClients,
  everyPage,
  functionChoices,
  lambdaApi,
  lambdaUri,
  methodCreateApi,
  NO_SUCH_API,
  permissionOf,
  plain,
  policyStatements,
  putMockMethod,
  restApiIds,
  restApiModule,
  restChangeApi,
  restFormat,
  restStageApi,
  rootId,
  sourceArn,
  sourceOf,
  testApi,
  testAvailability,
  UNCALLED_ADDRESS,
  v2Api,
  v2ApiIds,
  type MethodInput,
} from './services/apigateway/apigateway-requests';

/** The most APIs a check makes before it gives up on a second page. */
const MOST_MADE = 200;

test('studio.apigateway-request-list-apis', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const api = await apisApi(studio);
  const format = await apigatewayFormat(studio);
  const described = await d.rest.createRestApi({
    name: `${d.prefix}-rest`,
    description: 'a description',
    endpointConfiguration: { types: ['REGIONAL'] },
  });
  const oneSpace = await d.rest.createRestApi({ name: `${d.prefix}-a b` });
  const twoSpaces = await d.rest.createRestApi({ name: `${d.prefix}-a  b` });
  const http = await d.v2.createApi({ Name: `${d.prefix}-http`, ProtocolType: 'HTTP' });
  const ws = await d.v2.createApi({ Name: `${d.prefix}-ws`, ProtocolType: 'WEBSOCKET', RouteSelectionExpression: '$request.body.action' });

  const restRows = (await everyPage((position) => api.readRestApis(studio.endpoint, position, studio.signal))).flat();
  for (const made of [described, oneSpace, twoSpaces]) {
    const direct = await d.rest.getRestApi({ restApiId: made.id! });
    const rows = restRows.filter((row) => row.id === made.id);
    expect(rows.length, `readRestApis, every position: ${String(made.name)} once`).toBe(1);
    expect(
      { ...rows[0], createdDate: rows[0]?.createdDate?.getTime() },
      `${String(made.name)}: the ID, name, description, endpoint type and creation time the emulator reports`,
    ).toEqual({
      id: direct.id,
      name: direct.name,
      kind: 'REST',
      description: direct.description,
      createdDate: direct.createdDate?.getTime(),
      endpointTypes: direct.endpointConfiguration?.types ?? [],
    });
  }
  const nameOf = (id: string | undefined) => restRows.find((row) => row.id === id)?.name;
  expect([nameOf(oneSpace.id), nameOf(twoSpaces.id)], 'the two names that differ by spaces, as they are').toEqual([
    `${d.prefix}-a b`,
    `${d.prefix}-a  b`,
  ]);

  const v2Rows = (await everyPage((token) => api.readV2Apis(studio.endpoint, token, studio.signal))).flat();
  const rowOf = async (id: string) => {
    const rows = v2Rows.filter((row) => row.id === id);
    expect(rows.length, `readV2Apis, every token: ${id} once`).toBe(1);
    const protocol = (await d.v2.getApi({ ApiId: id })).ProtocolType;
    if (protocol !== 'HTTP' && protocol !== 'WEBSOCKET') throw new Error(`the emulator reports the protocol ${String(protocol)} for ${id}`);
    expect(rows[0]!.kind, `${id}: Studio's word for the protocol the emulator reports (AG1)`).toBe(format.apiKindText(protocol));
    return { row: rows[0]!, protocol };
  };
  const httpRow = await rowOf(http.ApiId!);
  const wsRow = await rowOf(ws.ApiId!);
  expect(httpRow.row.kind, 'apiKindText of the HTTP and of the WebSocket API: two words that differ (AG6)').not.toBe(wsRow.row.kind);
  expect(wsRow.row.kind, 'the WebSocket one is not the raw value (AG6)').not.toBe(wsRow.protocol);

  const type = restRows.find((row) => row.id === described.id)?.endpointTypes[0];
  expect(type, 'Given: an endpoint type read of the REST API').toBeTruthy();
  const word = format.endpointTypeText(type!);
  expect(word.trim(), 'endpointTypeText: a word (AG6)').not.toBe('');
  expect(word, 'endpointTypeText: not the raw value (AG6)').not.toBe(type);
});

test('studio.apigateway-request-list-apis-pages', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const api = await apisApi(studio);
  const sent = sentBodies(ctx);
  await api.readRestApis(studio.endpoint, undefined, studio.signal);
  const restSize = sentQueryNumber(sent, '/restapis', 'limit');
  await api.readV2Apis(studio.endpoint, undefined, studio.signal);
  const v2Size = sentQueryNumber(sent, '/v2/apis', 'maxResults');

  const rest: string[] = [];
  const makeRest = async () => {
    rest.push((await d.rest.createRestApi({ name: `${d.prefix}-r${String(rest.length).padStart(3, '0')}` })).id!);
  };
  await makeRest();
  while ((await d.rest.getRestApis({ limit: restSize })).position === undefined) {
    if (rest.length >= MOST_MADE) throw new EnvError(`a direct GetRestApis of ${String(restSize)} gives no position after ${String(MOST_MADE)} APIs`);
    await makeRest();
  }
  // Should the emulator give a position for a list that ends with the page, one more API is on the second page.
  await makeRest();
  const http: string[] = [];
  const makeHttp = async () => {
    http.push((await d.v2.createApi({ Name: `${d.prefix}-h${String(http.length).padStart(3, '0')}`, ProtocolType: 'HTTP' })).ApiId!);
  };
  await makeHttp();
  while ((await d.v2.getApis({ MaxResults: String(v2Size) })).NextToken === undefined) {
    if (http.length >= MOST_MADE) throw new EnvError(`a direct GetApis of ${String(v2Size)} gives no token after ${String(MOST_MADE)} APIs`);
    await makeHttp();
  }
  await makeHttp();

  const restPages = await everyPage((position) => api.readRestApis(studio.endpoint, position, studio.signal));
  expect(restPages[0]?.length, "readRestApis, no position: as many APIs as Studio's page size").toBe(restSize);
  expect(restPages.length, 'and a position').toBeGreaterThan(1);
  const restListed = restPages.flat().map((row) => row.id);
  for (const id of rest) expect(restListed.filter((given) => given === id).length, `the REST API ${id} is given once`).toBe(1);

  const v2Pages = await everyPage((token) => api.readV2Apis(studio.endpoint, token, studio.signal));
  expect(v2Pages[0]?.length, "readV2Apis, no token: as many APIs as Studio's page size").toBe(v2Size);
  expect(v2Pages.length, 'and a token').toBeGreaterThan(1);
  const v2Listed = v2Pages.flat().map((row) => row.id);
  for (const id of http) expect(v2Listed.filter((given) => given === id).length, `the HTTP API ${id} is given once`).toBe(1);
});

test('studio.apigateway-request-create-and-delete-apis', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { createApi } = await apiCreateApi(studio);
  const { deleteApi } = await apiDeleteApi(studio);
  const lists = await apisApi(studio);
  const { readRestApi } = await restApiModule(studio);
  const { getV2Api } = await v2Api(studio);

  const rest = await createApi(studio.endpoint, { kind: 'REST', name: `${d.prefix}-rest`, description: 'made by the form', endpointType: 'REGIONAL' }, studio.signal);
  const restHeld = await d.rest.getRestApi({ restApiId: rest.id });
  expect(
    { name: restHeld.name, description: restHeld.description, types: restHeld.endpointConfiguration?.types },
    'a REST form: the emulator reports that name, description and endpoint type',
  ).toEqual({ name: `${d.prefix}-rest`, description: 'made by the form', types: ['REGIONAL'] });

  const bare = await createApi(studio.endpoint, { kind: 'REST', name: `${d.prefix}-bare`, description: '', endpointType: 'REGIONAL' }, studio.signal);
  expect((await d.rest.getRestApi({ restApiId: bare.id })).description ?? '', 'a REST form with no description: none').toBe('');

  const http = await createApi(studio.endpoint, { kind: 'HTTP', name: `${d.prefix}-http`, description: '', defaultStage: 'create' }, studio.signal);
  expect(http.stageFailure, 'an HTTP form with the $default stage: no stage failure').toBeUndefined();
  expect((await d.v2.getApi({ ApiId: http.id })).ProtocolType, 'the emulator reports the protocol the form sent').toBe('HTTP');
  expect(
    ((await d.v2.getStages({ ApiId: http.id })).Items ?? []).map((stage) => ({ name: stage.StageName, auto: stage.AutoDeploy })),
    'and a stage $default that deploys automatically',
  ).toEqual([{ name: '$default', auto: true }]);

  const staged = await createApi(studio.endpoint, { kind: 'HTTP', name: `${d.prefix}-nostage`, description: '', defaultStage: 'skip' }, studio.signal);
  expect((await d.v2.getStages({ ApiId: staged.id })).Items ?? [], 'an HTTP form with no stage: the emulator reports the API with no stage').toEqual([]);
  expect((await d.v2.getApi({ ApiId: staged.id })).Name, 'and the API').toBe(`${d.prefix}-nostage`);

  const restRows = (await everyPage((position) => lists.readRestApis(studio.endpoint, position, studio.signal))).flat();
  for (const id of [rest.id, bare.id]) {
    const row = restRows.find((listed) => listed.id === id);
    if (row === undefined) throw new Error(`readRestApis does not list ${id}`);
    await deleteApi(studio.endpoint, row, studio.signal);
    expect(await restApiIds(d.rest), `deleteApi of ${row.name}: GetRestApis no longer lists it`).not.toContain(id);
    expect(await readRestApi(studio.endpoint, id, studio.signal), `readRestApi of ${id}: not found (AG5)`).toBeNull();
  }
  const v2Rows = (await everyPage((token) => lists.readV2Apis(studio.endpoint, token, studio.signal))).flat();
  for (const id of [http.id, staged.id]) {
    const row = v2Rows.find((listed) => listed.id === id);
    if (row === undefined) throw new Error(`readV2Apis does not list ${id}`);
    await deleteApi(studio.endpoint, row, studio.signal);
    expect(await v2ApiIds(d.v2), `deleteApi of ${row.name}: GetApis no longer lists it`).not.toContain(id);
    expect(await getV2Api(studio.endpoint, id, studio.signal), `getV2Api of ${id}: not found (AG5)`).toEqual({ found: false });
  }
});

test('studio.apigateway-request-read-a-rest-api', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const api = await restApiModule(studio);
  const format = await apigatewayFormat(studio);
  const { orderedResources, restIntegration } = await restFormat(studio);
  const { testUnavailableReason } = await testAvailability(studio);
  const fn = await d.makeFunction('fn');
  const made = await d.rest.createRestApi({ name: `${d.prefix}-serves`, description: 'what it serves' });
  const id = made.id!;
  const root = await rootId(d.rest, id);
  const items = await d.rest.createResource({ restApiId: id, parentId: root, pathPart: 'items' });
  const item = await d.rest.createResource({ restApiId: id, parentId: items.id!, pathPart: '{id}' });
  const other = await d.rest.createResource({ restApiId: id, parentId: root, pathPart: 'other' });
  await putMockMethod(d.rest, id, items.id!, 'GET', `{"from": "${d.prefix}"}`);
  const post = { restApiId: id, resourceId: items.id!, httpMethod: 'POST' };
  await d.rest.putMethod({ ...post, authorizationType: 'AWS_IAM', apiKeyRequired: true });
  await d.rest.putIntegration({ ...post, type: 'AWS_PROXY', integrationHttpMethod: 'POST', uri: lambdaUri(fn.arn) });
  const any = { restApiId: id, resourceId: item.id!, httpMethod: 'ANY' };
  await d.rest.putMethod({ ...any, authorizationType: 'NONE' });
  await d.rest.putIntegration({ ...any, type: 'HTTP_PROXY', integrationHttpMethod: 'ANY', uri: UNCALLED_ADDRESS });
  const linked = { restApiId: id, resourceId: other.id!, httpMethod: 'GET' };
  await d.rest.putMethod({ ...linked, authorizationType: 'NONE' });
  await d.rest.putIntegration({
    ...linked,
    type: 'HTTP_PROXY',
    integrationHttpMethod: 'GET',
    uri: UNCALLED_ADDRESS,
    connectionType: 'VPC_LINK',
    connectionId: 'link01',
  });
  const deployment = await d.rest.createDeployment({ restApiId: id, stageName: 'dev' });
  await d.rest.createStage({ restApiId: id, stageName: 'prod', deploymentId: deployment.id!, description: 'the second stage' });
  // After the deployment: the emulator deploys no API that holds a method with no integration.
  await d.rest.putMethod({ restApiId: id, resourceId: item.id!, httpMethod: 'DELETE', authorizationType: 'NONE' });
  expect(await restApiIds(d.rest), 'Given: an ID no API holds').not.toContain(NO_SUCH_API);

  const read = await api.readRestApi(studio.endpoint, id, studio.signal);
  const direct = await d.rest.getRestApi({ restApiId: id });
  expect(read, 'readRestApi: found').not.toBeNull();
  expect(
    { name: read?.name, description: read?.description, types: read?.endpointConfiguration?.types },
    'with the name, description and endpoint type the emulator reports',
  ).toEqual({ name: direct.name, description: direct.description, types: direct.endpointConfiguration?.types });
  expect(await api.readRestApi(studio.endpoint, NO_SUCH_API, studio.signal), 'with the ID not held: not found (AG5)').toBeNull();

  const resources = (await everyPage((position) => api.readRestResources(studio.endpoint, id, position, studio.signal))).flat();
  const byId = <T extends { id?: string | undefined }>(list: T[]) => [...list].sort((x, y) => ((x.id ?? '') < (y.id ?? '') ? -1 : 1));
  const directResources = (await d.rest.getResources({ restApiId: id, limit: 500, embed: ['methods'] })).items ?? [];
  expect(byId(resources), 'readRestResources, every position: every resource with its ID, path and methods').toEqual(byId(directResources));
  expect(resources.map((resource) => resource.path).sort(), 'Given: the four resources').toEqual(['/', '/items', '/items/{id}', '/other']);

  const ordered = orderedResources(resources).map(({ resource }) => resource.path ?? '');
  expect(ordered[0], 'orderedResources: the root first (AG7)').toBe('/');
  for (const [index, path] of ordered.entries()) {
    if (path === '/') continue;
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    const at = ordered.indexOf(parent);
    expect(at >= 0 && at < index, `orderedResources: ${path} after its parent ${parent} (AG7)`).toBe(true);
  }

  const integrationOf = (path: string, method: string) => resources.find((resource) => resource.path === path)?.resourceMethods?.[method]?.methodIntegration;
  const methodOf = (path: string, method: string) => resources.find((resource) => resource.path === path)?.resourceMethods?.[method];
  const mock = integrationOf('/items', 'GET');
  const lambda = integrationOf('/items', 'POST');
  const address = integrationOf('/items/{id}', 'ANY');
  const throughLink = integrationOf('/other', 'GET');
  for (const [what, integration] of [['the mock', mock], ['the Lambda proxy', lambda], ['the HTTP proxy', address], ['the VPC link', throughLink]] as const) {
    expect(integration, `Given: the integration of ${what} method is read`).toBeDefined();
  }
  expect(methodOf('/items/{id}', 'DELETE'), 'Given: the method with no integration is read').toBeDefined();
  expect(integrationOf('/items/{id}', 'DELETE'), 'Given: it has no integration').toBeUndefined();

  expect(restIntegration(mock), 'restIntegration of the mock method: its kind, no target (AG8)').toEqual({ kind: format.integrationTypeText(mock!.type!) });
  expect(restIntegration(lambda), "of the Lambda proxy method: the function's ARN (AG8)").toMatchObject({
    kind: format.integrationTypeText(lambda!.type!),
    target: fn.arn,
  });
  expect(restIntegration(address), 'of the HTTP proxy method: the address (AG8)').toMatchObject({
    kind: format.integrationTypeText(address!.type!),
    target: UNCALLED_ADDRESS,
  });
  const none = restIntegration(undefined);
  expect({ target: none.target, label: none.label }, 'of the method with no integration: none (AG8)').toEqual({ target: undefined, label: undefined });
  expect([mock, lambda, address].map((integration) => restIntegration(integration).kind), 'and its kind is none of the others').not.toContain(none.kind);

  expect(
    [mock, lambda, address, undefined].map((integration) => testUnavailableReason(integration)),
    'testUnavailableReason: no reason but for the method through the VPC link (AG8)',
  ).toEqual([undefined, undefined, undefined, undefined]);
  expect((testUnavailableReason(throughLink) ?? '').trim(), 'a reason for the method through the VPC link (AG8)').not.toBe('');

  const one = await api.readRestResource(studio.endpoint, id, items.id!, studio.signal);
  expect(one, 'readRestResource: that resource').not.toBeNull();
  expect(plain(one!), 'as the emulator reports it').toEqual(plain(await d.rest.getResource({ restApiId: id, resourceId: items.id! })));
  expect(Object.keys(one?.resourceMethods ?? {}).sort(), 'with its methods: the two the Given put on it').toEqual(['GET', 'POST']);

  const stage = (list: { stageName?: string | undefined; deploymentId?: string | undefined; description?: string | undefined }[]) =>
    list.map(({ stageName, deploymentId, description }) => ({ stageName, deploymentId, description })).sort((x, y) => ((x.stageName ?? '') < (y.stageName ?? '') ? -1 : 1));
  const stages = stage(await api.readRestStages(studio.endpoint, id, studio.signal));
  expect(stages, 'readRestStages: the name, deployment ID and description the emulator reports').toEqual(stage((await d.rest.getStages({ restApiId: id })).item ?? []));
  expect(stages.map(({ stageName, deploymentId }) => ({ stageName, deploymentId })), 'the two stages of one deployment').toEqual([
    { stageName: 'dev', deploymentId: deployment.id },
    { stageName: 'prod', deploymentId: deployment.id },
  ]);

  const types = [lambda!.type!, address!.type!, mock!.type!];
  const words = types.map((type) => format.integrationTypeText(type));
  expect(new Set(words).size, 'integrationTypeText of the three types: three words that differ (AG6)').toBe(3);
  for (const [index, word] of words.entries()) expect(word, `integrationTypeText of ${types[index]!}: not the raw value (AG6)`).not.toBe(types[index]);
});

test('studio.apigateway-request-change-a-rest-api', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { readRestApi } = await restApiModule(studio);
  const change = await restChangeApi(studio);
  const { deleteRestStage } = await restStageApi(studio);
  const made = await d.rest.createRestApi({ name: `${d.prefix}-change`, description: 'kept' });
  const id = made.id!;
  const root = await rootId(d.rest, id);
  const a = await d.rest.createResource({ restApiId: id, parentId: root, pathPart: 'a' });
  await d.rest.createResource({ restApiId: id, parentId: a.id!, pathPart: 'b' });
  await putMockMethod(d.rest, id, a.id!, 'GET', '{}');
  await d.rest.createDeployment({ restApiId: id, stageName: 'dev' });
  const paths = async () => ((await d.rest.getResources({ restApiId: id, limit: 500 })).items ?? []).map((resource) => resource.path).sort();
  const fieldsRead = async () => {
    const read = await readRestApi(studio.endpoint, id, studio.signal);
    if (read === null) throw new Error(`readRestApi gave no API for ${id}`);
    return { name: read.name ?? '', description: read.description ?? '' };
  };

  const opened = await fieldsRead();
  const renamed = `${d.prefix}-renamed`;
  await change.updateRestApi(studio.endpoint, id, opened, { ...opened, name: renamed }, studio.signal);
  const afterName = await d.rest.getRestApi({ restApiId: id });
  expect({ name: afterName.name, description: afterName.description }, 'the name alone changed: the new name and the description it held (AG11)').toEqual({
    name: renamed,
    description: 'kept',
  });
  const reopened = await fieldsRead();
  await change.updateRestApi(studio.endpoint, id, reopened, { ...reopened, description: '' }, studio.signal);
  const afterDescription = await d.rest.getRestApi({ restApiId: id });
  expect({ name: afterDescription.name, description: afterDescription.description ?? '' }, 'the description emptied: none, or an empty one').toEqual({
    name: renamed,
    description: '',
  });

  const underRoot = await change.createResource(studio.endpoint, id, root, 'c', studio.signal);
  expect((await d.rest.getResource({ restApiId: id, resourceId: underRoot.id! })).path, 'createResource under the root: a path under /').toBe('/c');
  const underA = await change.createResource(studio.endpoint, id, a.id!, 'd', studio.signal);
  expect((await d.rest.getResource({ restApiId: id, resourceId: underA.id! })).path, 'createResource under /a: a path under /a').toBe('/a/d');

  const methodsOfA = async () => Object.keys((await d.rest.getResource({ restApiId: id, resourceId: a.id!, embed: ['methods'] })).resourceMethods ?? {});
  expect(await methodsOfA(), 'Given: the method on /a').toEqual(['GET']);
  await change.deleteMethod(studio.endpoint, id, a.id!, 'GET', studio.signal);
  expect(await methodsOfA(), 'deleteMethod: the emulator reports /a with no method').toEqual([]);

  await change.deleteResource(studio.endpoint, id, a.id!, studio.signal);
  expect(await paths(), 'deleteResource of /a: neither /a nor what was under it').toEqual(['/', '/c']);

  const stageNames = async () => ((await d.rest.getStages({ restApiId: id })).item ?? []).map((stage) => stage.stageName);
  expect(await stageNames(), 'Given: the stage').toEqual(['dev']);
  await deleteRestStage(studio.endpoint, id, 'dev', studio.signal);
  expect(await stageNames(), 'deleteRestStage: the emulator reports no stage of that name').toEqual([]);
});

test('studio.apigateway-request-create-methods', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { createMethod } = await methodCreateApi(studio);
  // The form's functions come from the area's shared source since issue 680; its read is what `readFunctions` was.
  const source = (await functionChoices(studio)).lambdaFunctionChoices(studio.endpoint);
  const fn = await d.makeFunction('fn');
  const made = await d.rest.createRestApi({ name: `${d.prefix}-methods` });
  const id = made.id!;
  const created = await d.rest.createResource({ restApiId: id, parentId: await rootId(d.rest, id), pathPart: 'm' });
  const resource = { id: created.id!, path: '/m' };
  const at = (httpMethod: string) => ({ restApiId: id, resourceId: resource.id, httpMethod });
  const methods = async () => Object.keys((await d.rest.getResource({ restApiId: id, resourceId: resource.id, embed: ['methods'] })).resourceMethods ?? {}).sort();
  const input = (method: string, integration: MethodInput['integration']): MethodInput => ({
    resource,
    method,
    authorization: 'NONE',
    apiKeyRequired: false,
    integration,
  });
  expect(await policyStatements(d.lambda, fn.name), 'Given: a function with no policy').toEqual([]);

  const functions = (await everyPage((marker) => source.read(studio.endpoint, undefined, marker, studio.signal)))
    .flat()
    .filter((listed) => listed.arn === fn.arn)
    .map(({ name, arn }) => ({ name, arn }));
  const configuration = await d.lambda.getFunctionConfiguration({ FunctionName: fn.name });
  expect(functions, "the function source's read, every marker: the function once, with the name and ARN the emulator reports").toEqual([
    { name: configuration.FunctionName, arn: configuration.FunctionArn },
  ]);
  const chosen = functions[0]!;

  const body = '{"message": "ok"}';
  expect(await createMethod(studio.endpoint, id, input('GET', { kind: 'mock', body }), studio.signal), 'a mock').toEqual({ kind: 'created' });
  const mock = await d.rest.getMethod(at('GET'));
  expect(mock.methodIntegration?.type, 'the emulator reports the method with a mock integration').toBe('MOCK');
  expect(Object.keys(mock.methodResponses ?? {}), 'a method response').toHaveLength(1);
  expect(Object.values(mock.methodIntegration?.integrationResponses ?? {}).map((response) => Object.values(response.responseTemplates ?? {})), 'and an integration response of the body').toEqual([[body]]);

  expect(
    await createMethod(studio.endpoint, id, input('POST', { kind: 'lambda', function: chosen, allow: true }), studio.signal),
    'the function with the permission on: created, no warning',
  ).toEqual({ kind: 'created' });
  const proxy = await d.rest.getIntegration(at('POST'));
  expect({ type: proxy.type, uri: proxy.uri }, 'a Lambda proxy integration whose URI names the function').toEqual({ type: 'AWS_PROXY', uri: lambdaUri(fn.arn) });
  const given = await policyStatements(d.lambda, fn.name);
  expect(given.filter((statement) => allowsApi(statement, id, fn.arn)).length, 'a statement that lets API Gateway invoke it for this API (AG3, AG4)').toBe(1);

  expect(
    await createMethod(studio.endpoint, id, input('PUT', { kind: 'lambda', function: chosen, allow: false }), studio.signal),
    'the function with the permission off, on another HTTP method',
  ).toEqual({ kind: 'created' });
  expect((await d.rest.getIntegration(at('PUT'))).uri, 'the integration of the function').toBe(lambdaUri(fn.arn));
  expect(await policyStatements(d.lambda, fn.name), 'the policy holds no further statement').toEqual(given);

  expect(
    await createMethod(studio.endpoint, id, input('PATCH', { kind: 'http', address: UNCALLED_ADDRESS, method: 'GET' }), studio.signal),
    'an HTTP address and its method',
  ).toEqual({ kind: 'created' });
  const http = await d.rest.getIntegration(at('PATCH'));
  expect({ type: http.type, uri: http.uri, method: http.httpMethod }, 'an HTTP proxy integration with that address and method').toEqual({
    type: 'HTTP_PROXY',
    uri: UNCALLED_ADDRESS,
    method: 'GET',
  });

  const before = await methods();
  const refused = await createMethod(studio.endpoint, id, input('DELETE', { kind: 'http', address: 'not-a-url', method: 'GET' }), studio.signal);
  expect(refused.kind, 'an address the emulator refuses as an integration: removed').toBe('removed');
  expect(refused.failure, 'with the failure').toBeDefined();
  expect(await methods(), 'and the emulator reports no method of that kind on the resource').toEqual(before);

  const held = plain(await d.rest.getMethod(at('GET')));
  const unchanged = await createMethod(studio.endpoint, id, input('GET', { kind: 'http', address: UNCALLED_ADDRESS, method: 'GET' }), studio.signal);
  expect(unchanged.kind, 'an HTTP method the resource already has: unchanged').toBe('unchanged');
  expect(unchanged.failure, 'with the failure').toBeDefined();
  expect(plain(await d.rest.getMethod(at('GET'))), 'and the emulator reports the method as it was').toEqual(held);
});

test('studio.apigateway-request-lambda-permission', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { readPolicy } = await lambdaApi(studio);
  const { permissionInput, allowApiInvocation } = await permissionOf(studio);
  const api = await d.rest.createRestApi({ name: `${d.prefix}-permission` });
  const id = api.id!;
  const none = await d.makeFunction('none');
  const same = await d.makeFunction('same');
  const taken = await d.makeFunction('taken');
  await d.lambda.addPermission(permissionInput(id, same.arn));
  await d.lambda.addPermission({ ...permissionInput(id, taken.arn), SourceArn: sourceArn('another000', taken.arn) });
  const sameBefore = await policyStatements(d.lambda, same.name);
  const takenBefore = await policyStatements(d.lambda, taken.name);
  expect(await policyStatements(d.lambda, none.name), 'Given: the first has no policy').toEqual([]);
  expect(sameBefore.map((statement) => allowsApi(statement, id, same.arn)), "Given: the second holds a statement for the API's source").toEqual([true]);
  expect(takenBefore.map((statement) => allowsApi(statement, id, taken.arn)), 'Given: the third holds one for another source').toEqual([false]);

  expect(await readPolicy(studio.endpoint, none.arn, studio.signal), 'readPolicy of the first: no statement (AG2)').toBeNull();
  expect(await readPolicy(studio.endpoint, same.arn, studio.signal), 'readPolicy of the second: its statement').toEqual(sameBefore);

  expect(await allowApiInvocation(studio.endpoint, id, none.arn, studio.signal), 'allowApiInvocation of the first: given').toEqual({ kind: 'given' });
  const built = permissionInput(id, none.arn);
  expect(
    (await policyStatements(d.lambda, none.name)).map((statement) => ({
      sid: statement.Sid,
      effect: statement.Effect,
      action: statement.Action,
      principal: statement.Principal?.Service,
      source: sourceOf(statement),
    })),
    'the emulator reports the statement permissionInput builds, with the effect of the one added directly (AG3, AG4)',
  ).toEqual([{ sid: built.StatementId, effect: sameBefore[0]?.Effect, action: built.Action, principal: built.Principal, source: built.SourceArn }]);

  expect(await allowApiInvocation(studio.endpoint, id, same.arn, studio.signal), 'of the second: given (AG3)').toEqual({ kind: 'given' });
  expect(await policyStatements(d.lambda, same.name), 'and the policy is as it was').toEqual(sameBefore);

  const notGiven = await allowApiInvocation(studio.endpoint, id, taken.arn, studio.signal);
  expect(notGiven.kind, 'of the third: not given (AG3)').toBe('not-given');
  expect(notGiven.kind === 'not-given' ? notGiven.reason.trim() : '', 'with a reason').not.toBe('');
  expect(await policyStatements(d.lambda, taken.name), 'and the policy is as it was').toEqual(takenBefore);
});

test('studio.apigateway-request-deploy-and-test', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { deployRestApi } = await restStageApi(studio);
  const { testInvokeMethod } = await testApi(studio);
  const made = await d.rest.createRestApi({ name: `${d.prefix}-deploy` });
  const id = made.id!;
  const echo = await d.rest.createResource({ restApiId: id, parentId: await rootId(d.rest, id), pathPart: 'echo' });
  await putMockMethod(d.rest, id, echo.id!, 'GET', `{"echo": "${d.prefix}"}`);
  await putMockMethod(d.rest, id, echo.id!, 'POST', `{"posted": "${d.prefix}"}`);
  const stageOf = async () => ((await d.rest.getStages({ restApiId: id })).item ?? []).filter((stage) => stage.stageName === 'dev');

  await deployRestApi(studio.endpoint, id, { stageName: 'dev', description: 'the first' }, studio.signal);
  const first = await stageOf();
  expect(first.length, 'deployRestApi to a new stage name: the emulator reports the stage').toBe(1);
  expect(first[0]?.deploymentId, 'with a deployment').toBeTruthy();
  await deployRestApi(studio.endpoint, id, { stageName: 'dev', description: '' }, studio.signal);
  const second = await stageOf();
  expect(second.length, 'to that stage again: the stage').toBe(1);
  expect(second[0]?.deploymentId, 'with a deployment').toBeTruthy();
  expect(second[0]?.deploymentId, 'another deployment').not.toBe(first[0]?.deploymentId);

  const get = { restApiId: id, resourceId: echo.id!, httpMethod: 'GET', pathWithQueryString: '/echo' };
  const answer = await testInvokeMethod(studio.endpoint, get, studio.signal);
  const direct = await d.rest.testInvokeMethod(get);
  expect({ status: answer.status, body: answer.body }, 'testInvokeMethod of the mock method: the status and the body of the same test asked directly').toEqual({
    status: direct.status,
    body: direct.body,
  });
  expect((answer.log ?? '').trim(), 'a log that is not empty').not.toBe('');
  expect(typeof answer.latency, 'and a latency that is a number').toBe('number');

  const post = {
    restApiId: id,
    resourceId: echo.id!,
    httpMethod: 'POST',
    pathWithQueryString: '/echo?x=1',
    headers: { 'X-Check': 'one' },
    body: '{"sent": true}',
  };
  const posted = await testInvokeMethod(studio.endpoint, post, studio.signal);
  const postedDirect = await d.rest.testInvokeMethod(post);
  expect({ status: posted.status, body: posted.body }, 'with a query string, a header and a body: the status and the body of the same test asked directly').toEqual({
    status: postedDirect.status,
    body: postedDirect.body,
  });
});

// Issue 680 (test-criteria/apigateway.md): the create form's "Copy from" and tags.
test('studio.apigateway-request-create-apis-copied-and-tagged', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { createApi } = await apiCreateApi(studio);
  const { readRestApi } = await restApiModule(studio);
  const { getV2Api } = await v2Api(studio);
  const tags = { team: 'checks', stage: 'local' };
  const source = await d.rest.createRestApi({ name: `${d.prefix}-source` });
  await d.rest.createResource({ restApiId: source.id!, parentId: await rootId(d.rest, source.id!), pathPart: 'items' });
  const paths = async (restApiId: string) =>
    ((await d.rest.getResources({ restApiId, limit: 500 })).items ?? []).map((resource) => resource.path).sort();

  const rest = await createApi(
    studio.endpoint,
    { kind: 'REST', name: `${d.prefix}-copy`, description: '', endpointType: 'REGIONAL', cloneFrom: source.id!, tags },
    studio.signal,
  );
  expect((await d.rest.getRestApi({ restApiId: rest.id })).tags, 'a REST form with "Copy from" and two tags: the emulator reports the tags').toEqual(tags);
  const sourcePaths = await paths(source.id!);
  expect(sourcePaths, 'Given: the source holds its root and the resource under it').toHaveLength(2);
  expect(await paths(rest.id), "and the source's resource paths").toEqual(sourcePaths);
  expect((await readRestApi(studio.endpoint, rest.id, studio.signal))?.tags, 'readRestApi holds the tags the page shows').toEqual(tags);

  const http = await createApi(
    studio.endpoint,
    { kind: 'HTTP', name: `${d.prefix}-tagged`, description: '', defaultStage: 'skip', tags },
    studio.signal,
  );
  expect((await d.v2.getApi({ ApiId: http.id })).Tags, 'an HTTP form with two tags: the emulator reports the tags').toEqual(tags);
  const read = await getV2Api(studio.endpoint, http.id, studio.signal);
  expect(read.found ? read.api.Tags : undefined, 'getV2Api holds the tags the page shows').toEqual(tags);
});
