// Request checks of API Gateway's HTTP and WebSocket APIs (issue 741, test-criteria/apigateway.md, "Request scenarios
// of API Gateway", the file of `v2-api.ts`, `route-create-api.ts`, `v2-route-change-api.ts` and `v2-stage-api.ts`;
// readings AG3 to AG6, AG9). Each check names what it makes with its own prefix and removes it when it ends
// (`directClients`). What a line compares is read from the emulator in the run with the direct clients.
//
// Ids: `studio.apigateway-request-read-a-v2-api`, `studio.apigateway-request-create-routes`,
// `studio.apigateway-request-change-a-v2-api`.

import { expect, test } from './support/request-check';
import {
  allowsApi,
  apigatewayFormat,
  directClients,
  everyPage,
  NO_SUCH_API,
  plain,
  policyStatements,
  routeCreateApi,
  UNCALLED_ADDRESS,
  v2Api,
  v2ApiIds,
  v2Format,
  v2RouteChangeApi,
  v2StageApi,
  type Direct,
} from './services/apigateway/apigateway-requests';

/** An HTTP proxy integration of `apiId` to an address no request reaches, made directly; its ID. */
async function httpIntegration(d: Direct, apiId: string, suffix: string): Promise<string> {
  const made = await d.v2.createIntegration({
    ApiId: apiId,
    IntegrationType: 'HTTP_PROXY',
    IntegrationMethod: 'GET',
    IntegrationUri: `${UNCALLED_ADDRESS}/${suffix}`,
    PayloadFormatVersion: '1.0',
  });
  return made.IntegrationId!;
}

const sorted = <T>(list: T[], key: (item: T) => string | undefined): T[] => [...list].sort((x, y) => ((key(x) ?? '') < (key(y) ?? '') ? -1 : 1));

test('studio.apigateway-request-read-a-v2-api', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const api = await v2Api(studio);
  const format = await apigatewayFormat(studio);
  const { routeIntegrationId, stageInvokeAddress } = await v2Format(studio);
  const fn = await d.makeFunction('fn');
  const made = await d.v2.createApi({ Name: `${d.prefix}-hserves`, ProtocolType: 'HTTP' });
  const id = made.ApiId!;
  const lambda = await d.v2.createIntegration({ ApiId: id, IntegrationType: 'AWS_PROXY', IntegrationUri: fn.arn, PayloadFormatVersion: '2.0' });
  const http = await httpIntegration(d, id, 'default');
  await d.v2.createRoute({ ApiId: id, RouteKey: 'GET /one', AuthorizationType: 'NONE', Target: `integrations/${lambda.IntegrationId!}` });
  await d.v2.createRoute({ ApiId: id, RouteKey: '$default', AuthorizationType: 'AWS_IAM', Target: `integrations/${http}` });
  await d.v2.createStage({ ApiId: id, StageName: '$default', AutoDeploy: true });
  await d.v2.createStage({ ApiId: id, StageName: 'dev', AutoDeploy: false });
  const ws = await d.v2.createApi({ Name: `${d.prefix}-ws`, ProtocolType: 'WEBSOCKET', RouteSelectionExpression: '$request.body.action' });
  expect(await v2ApiIds(d.v2), 'Given: an ID no API holds').not.toContain(NO_SUCH_API);

  for (const apiId of [id, ws.ApiId!]) {
    const read = await api.getV2Api(studio.endpoint, apiId, studio.signal);
    const direct = await d.v2.getApi({ ApiId: apiId });
    expect(read.found, `getV2Api of ${apiId}: found`).toBe(true);
    if (read.found) {
      expect(
        { name: read.api.Name, protocol: read.api.ProtocolType, endpoint: read.api.ApiEndpoint },
        'with the name, protocol and endpoint the emulator reports',
      ).toEqual({ name: direct.Name, protocol: direct.ProtocolType, endpoint: direct.ApiEndpoint });
    }
  }
  expect(await api.getV2Api(studio.endpoint, NO_SUCH_API, studio.signal), 'with the ID not held: not found (AG5)').toEqual({ found: false });

  const routes = (await everyPage((token) => api.readV2Routes(studio.endpoint, id, token, studio.signal))).flat();
  const integrations = (await everyPage((token) => api.readV2Integrations(studio.endpoint, id, token, studio.signal))).flat();
  const routeShape = (list: { RouteKey?: string | undefined; AuthorizationType?: string | undefined; Target?: string | undefined }[]) =>
    sorted(list.map(({ RouteKey, AuthorizationType, Target }) => ({ RouteKey, AuthorizationType, Target })), (route) => route.RouteKey);
  expect(routeShape(routes), 'readV2Routes, every token: the key, authorization and target the emulator reports').toEqual(
    routeShape((await d.v2.getRoutes({ ApiId: id })).Items ?? []),
  );
  expect(routes.map((route) => route.RouteKey).sort(), 'the two routes').toEqual(['$default', 'GET /one']);
  const integrationIds = integrations.map((integration) => integration.IntegrationId);
  for (const route of routes) {
    expect(integrationIds, `routeIntegrationId of ${String(route.RouteKey)} is the ID of an integration read (AG9)`).toContain(routeIntegrationId(route));
  }

  const integrationShape = (
    list: { IntegrationId?: string | undefined; IntegrationType?: string | undefined; IntegrationUri?: string | undefined; IntegrationMethod?: string | undefined }[],
  ) =>
    sorted(
      list.map(({ IntegrationId, IntegrationType, IntegrationUri, IntegrationMethod }) => ({ IntegrationId, IntegrationType, IntegrationUri, IntegrationMethod })),
      (integration) => integration.IntegrationId,
    );
  expect(integrationShape(integrations), 'readV2Integrations, every token: the type, URI and method the emulator reports').toEqual(
    integrationShape((await d.v2.getIntegrations({ ApiId: id })).Items ?? []),
  );
  expect(integrationIds.sort(), 'the two integrations').toEqual([lambda.IntegrationId!, http].sort());

  const types = integrations.map((integration) => integration.IntegrationType ?? '');
  const words = types.map((type) => format.integrationTypeText(type));
  expect(new Set(words).size, 'integrationTypeText of the two types: two words that differ (AG6)').toBe(2);
  for (const [index, word] of words.entries()) expect(word, `integrationTypeText of ${types[index]!}: not the raw value (AG6)`).not.toBe(types[index]);

  const stages = (await everyPage((token) => api.readV2Stages(studio.endpoint, id, token, studio.signal))).flat();
  expect(stages.map((stage) => stage.StageName).sort(), 'readV2Stages, every token: the two stages').toEqual(['$default', 'dev']);
  const direct = await d.v2.getApi({ ApiId: id });
  const endpoint = direct.ApiEndpoint ?? '';
  expect(endpoint.trim(), 'Given: the emulator reports an endpoint').not.toBe('');
  const read = await api.getV2Api(studio.endpoint, id, studio.signal);
  if (!read.found) throw new Error(`getV2Api gave no API for ${id}`);
  const addressOf = (name: string) => stageInvokeAddress(read.api, stages.find((stage) => stage.StageName === name)!);
  expect(addressOf('$default'), "stageInvokeAddress of $default: the API's endpoint (AG9)").toBe(endpoint);
  expect(addressOf('dev'), 'of dev: the endpoint followed by the name (AG9)').toBe(`${endpoint.replace(/\/$/, '')}/dev`);
});

test('studio.apigateway-request-create-routes', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { createRoute } = await routeCreateApi(studio);
  const { readV2Integrations } = await v2Api(studio);
  const fn = await d.makeFunction('fn');
  const chosen = { name: fn.name, arn: fn.arn };
  const made = await d.v2.createApi({ Name: `${d.prefix}-hroutes`, ProtocolType: 'HTTP' });
  const id = made.ApiId!;
  const routeOf = async (key: string) => ((await d.v2.getRoutes({ ApiId: id })).Items ?? []).find((route) => route.RouteKey === key);
  const integrationsHeld = async () => (await d.v2.getIntegrations({ ApiId: id })).Items ?? [];
  const integrationOf = async (key: string) => {
    const target = (await routeOf(key))?.Target;
    return (await integrationsHeld()).find((integration) => `integrations/${integration.IntegrationId ?? ''}` === target);
  };
  expect(await policyStatements(d.lambda, fn.name), 'Given: a function with no policy').toEqual([]);

  expect(
    await createRoute(studio.endpoint, id, { key: 'GET /fn', authorization: 'NONE', integration: { kind: 'lambda', function: chosen, payload: '1.0', allow: true } }, studio.signal),
    'a new Lambda integration with a payload version and the permission on: created, no warning',
  ).toEqual({ kind: 'created' });
  expect(await routeOf('GET /fn'), 'the emulator reports the route').toBeDefined();
  const first = await integrationOf('GET /fn');
  expect(
    { type: first?.IntegrationType, uri: first?.IntegrationUri, payload: first?.PayloadFormatVersion },
    "its integration with the function's ARN and that payload version",
  ).toEqual({ type: 'AWS_PROXY', uri: fn.arn, payload: '1.0' });
  const given = await policyStatements(d.lambda, fn.name);
  expect(given.filter((statement) => allowsApi(statement, id, fn.arn)).length, "a statement in the function's policy for this API (AG3, AG4)").toBe(1);

  expect(
    await createRoute(studio.endpoint, id, { key: 'POST /fn', authorization: 'NONE', integration: { kind: 'lambda', function: chosen, payload: '2.0', allow: false } }, studio.signal),
    'another route key, the permission off',
  ).toEqual({ kind: 'created' });
  const second = await integrationOf('POST /fn');
  expect({ type: second?.IntegrationType, uri: second?.IntegrationUri }, 'the emulator reports the route and its integration').toEqual({
    type: 'AWS_PROXY',
    uri: fn.arn,
  });
  expect(await policyStatements(d.lambda, fn.name), "the function's policy holds no further statement").toEqual(given);

  expect(
    await createRoute(studio.endpoint, id, { key: 'GET /out', authorization: 'NONE', integration: { kind: 'http', address: UNCALLED_ADDRESS, method: 'POST' } }, studio.signal),
    'a new HTTP integration of an address and a method',
  ).toEqual({ kind: 'created' });
  const out = await integrationOf('GET /out');
  expect(
    { type: out?.IntegrationType, uri: out?.IntegrationUri, method: out?.IntegrationMethod },
    'the emulator reports the route and an HTTP proxy integration with that address and method',
  ).toEqual({ type: 'HTTP_PROXY', uri: UNCALLED_ADDRESS, method: 'POST' });

  const read = (await everyPage((token) => readV2Integrations(studio.endpoint, id, token, studio.signal))).flat();
  const existing = read.find((integration) => integration.IntegrationId === out?.IntegrationId);
  if (existing?.IntegrationId === undefined) throw new Error('readV2Integrations does not give the HTTP integration');
  const idsBefore = (await integrationsHeld()).map((integration) => integration.IntegrationId).sort();
  expect(
    await createRoute(studio.endpoint, id, { key: 'GET /again', authorization: 'NONE', integration: { kind: 'existing', id: existing.IntegrationId } }, studio.signal),
    'an integration readV2Integrations gave',
  ).toEqual({ kind: 'created' });
  expect((await routeOf('GET /again'))?.Target, 'the emulator reports the route on that integration').toBe(`integrations/${existing.IntegrationId}`);
  expect((await integrationsHeld()).map((integration) => integration.IntegrationId).sort(), 'and no further integration').toEqual(idsBefore);

  const held = await routeOf('GET /fn');
  const taken = await createRoute(
    studio.endpoint,
    id,
    { key: 'GET /fn', authorization: 'NONE', integration: { kind: 'http', address: UNCALLED_ADDRESS, method: 'GET' } },
    studio.signal,
  );
  expect(taken.kind, 'a route key the API holds and a new HTTP integration: removed').toBe('removed');
  expect(taken.failure, 'with the failure').toBeDefined();
  expect(await routeOf('GET /fn'), 'the emulator reports the first route as it was').toEqual(held);
  expect((await integrationsHeld()).map((integration) => integration.IntegrationId).sort(), 'and no further integration').toEqual(idsBefore);
});

test('studio.apigateway-request-change-a-v2-api', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const change = await v2RouteChangeApi(studio);
  const stagesApi = await v2StageApi(studio);
  const made = await d.v2.createApi({ Name: `${d.prefix}-hchange`, ProtocolType: 'HTTP' });
  const id = made.ApiId!;
  const shared = await httpIntegration(d, id, 'shared');
  const own = await httpIntegration(d, id, 'own');
  const a = await d.v2.createRoute({ ApiId: id, RouteKey: 'GET /a', Target: `integrations/${shared}` });
  await d.v2.createRoute({ ApiId: id, RouteKey: 'GET /b', Target: `integrations/${shared}` });
  const c = await d.v2.createRoute({ ApiId: id, RouteKey: 'GET /c', Target: `integrations/${own}` });
  await d.v2.createStage({ ApiId: id, StageName: 'manual', AutoDeploy: false });
  const routeKeys = async () => ((await d.v2.getRoutes({ ApiId: id })).Items ?? []).map((route) => route.RouteKey).sort();
  const integrationIds = async () => ((await d.v2.getIntegrations({ ApiId: id })).Items ?? []).map((integration) => integration.IntegrationId).sort();
  const stageNames = async () => ((await d.v2.getStages({ ApiId: id })).Items ?? []).map((stage) => stage.StageName).sort();

  const renamed = `${d.prefix}-hrenamed`;
  await change.updateV2Api(studio.endpoint, id, { name: renamed, description: 'described' }, studio.signal);
  const updated = plain(await d.v2.getApi({ ApiId: id }));
  expect({ name: updated.Name, description: updated.Description }, 'updateV2Api: the emulator reports both').toEqual({ name: renamed, description: 'described' });

  expect(await change.isIntegrationShared(studio.endpoint, id, a.RouteId!, shared, studio.signal), 'isIntegrationShared of a route of the shared integration').toBe(true);
  expect(await change.isIntegrationShared(studio.endpoint, id, c.RouteId!, own, studio.signal), 'of the third route').toBe(false);

  expect(await change.deleteV2Route(studio.endpoint, id, { routeId: a.RouteId! }, studio.signal), 'deleteV2Route without the integration: no warning').toBeUndefined();
  expect(await routeKeys(), 'the emulator reports the other route').toEqual(['GET /b', 'GET /c']);
  expect(await integrationIds(), 'and the integration').toEqual([shared, own].sort());

  expect(
    await change.deleteV2Route(studio.endpoint, id, { routeId: c.RouteId!, integrationId: own }, studio.signal),
    'deleteV2Route of the third route with its integration: no warning is given',
  ).toBeUndefined();
  expect(await routeKeys(), 'the emulator reports no such route').toEqual(['GET /b']);
  expect(await integrationIds(), 'nor its integration').toEqual([shared]);

  await stagesApi.createV2Stage(studio.endpoint, id, { stageName: 'made', autoDeploy: false }, studio.signal);
  expect(await stageNames(), 'createV2Stage: the emulator reports the stage').toEqual(['made', 'manual']);

  const deploymentOf = async () => (await d.v2.getStage({ ApiId: id, StageName: 'manual' })).DeploymentId;
  const before = await deploymentOf();
  await stagesApi.deployV2Stage(studio.endpoint, id, 'manual', studio.signal);
  const deployed = await deploymentOf();
  expect(deployed, 'deployV2Stage: the emulator reports the stage with a deployment').toBeTruthy();
  expect(deployed, 'one it did not have').not.toBe(before);

  await stagesApi.deleteV2Stage(studio.endpoint, id, 'made', studio.signal);
  expect(await stageNames(), 'deleteV2Stage: the emulator reports no stage of that name').toEqual(['manual']);
  await stagesApi.deleteV2Stage(studio.endpoint, id, 'manual', studio.signal);
  expect(await stageNames(), 'deleteV2Stage of the other: none').toEqual([]);
});

// Issue 680 (test-criteria/apigateway.md): the stage dialog's description and tags.
test('studio.apigateway-request-create-a-v2-stage-described-and-tagged', async ({ ctx, studio }) => {
  const d = directClients(ctx, ctx.emulatorPort);
  const { createV2Stage } = await v2StageApi(studio);
  const { readV2Stages } = await v2Api(studio);
  const made = await d.v2.createApi({ Name: `${d.prefix}-staged`, ProtocolType: 'HTTP' });
  const id = made.ApiId!;
  const described = { description: 'made by the dialog', tags: { team: 'checks', stage: 'local' } };

  await createV2Stage(studio.endpoint, id, { stageName: 'dev', autoDeploy: false, ...described }, studio.signal);
  const held = await d.v2.getStage({ ApiId: id, StageName: 'dev' });
  expect(
    { description: held.Description, tags: held.Tags },
    'createV2Stage with a description and two tags: the emulator reports the stage with them',
  ).toEqual(described);
  const stages = (await everyPage((token) => readV2Stages(studio.endpoint, id, token, studio.signal))).flat();
  expect(
    stages.filter((stage) => stage.StageName === 'dev').map((stage) => ({ description: stage.Description, tags: stage.Tags })),
    'readV2Stages holds the description and the tags the page shows',
  ).toEqual([described]);
});
