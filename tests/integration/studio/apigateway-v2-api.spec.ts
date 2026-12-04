// An HTTP or WebSocket API's screen (issue 69, task 2): its routes, integrations and stages.
//
// `studio.apigateway-v2-api-page-shows-routes-integrations-stages`.
// The file's other check was moved to request checks and unit tests (issue 741).

import { expect, test } from './support';
import { SEOUL } from './support/service-screens';
import {
  APIS,
  at,
  button,
  containerOf,
  dateText,
  expectPairs,
  expectRow,
  fixture,
  link,
  loadingOf,
  pageHeading,
  pairValue,
  expectNamed,
  rowsOf,
  tableOf,
  v2ApiPath,
  type Fixture,
  NO_SUCH_API,
  v2ApiIds,
} from './services/apigateway/apigateway';
import type { Page } from '@playwright/test';

test.use({ timezoneId: SEOUL.timeZone });

/** A cell the scenario says nothing of: a deployment's ID, a date. */
const ANY = null;
const address = (name: string) => `http://127.0.0.1:1/${name}`;

/** A WebSocket API named `name` made outside with a `$connect` route to a mock integration and the stage `prod`. */
async function makeWebSocketApi(f: Fixture, name: string) {
  const api = await f.v2.createApi({
    Name: name,
    ProtocolType: 'WEBSOCKET',
    RouteSelectionExpression: '$request.body.action',
  });
  const ApiId = api.ApiId!;
  const mock = await f.v2.createIntegration({ ApiId, IntegrationType: 'MOCK' });
  await f.v2.createRoute({ ApiId, RouteKey: '$connect', Target: `integrations/${mock.IntegrationId!}` });
  await f.v2.createStage({ ApiId, StageName: 'prod' });
  return api;
}

/** An HTTP endpoint integration to `uri`, made outside. */
async function makeHttpIntegration(f: Fixture, ApiId: string, uri: string): Promise<string> {
  const made = await f.v2.createIntegration({
    ApiId,
    IntegrationType: 'HTTP_PROXY',
    IntegrationMethod: 'ANY',
    IntegrationUri: uri,
    PayloadFormatVersion: '1.0',
  });
  return made.IntegrationId!;
}

/** The three tables of the screen, each read. */
async function partsRead(page: Page) {
  const parts = {
    routes: tableOf(page, 'Routes'),
    integrations: tableOf(page, 'Integrations'),
    stages: tableOf(page, 'Stages'),
  };
  for (const part of Object.values(parts)) await expect(loadingOf(part)).toHaveCount(0);
  return parts;
}

test('studio.apigateway-v2-api-page-shows-routes-integrations-stages', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const fn = await f.makeFunction('fn');
  const made = await f.v2.createApi({ Name: `${f.prefix}-hserves`, ProtocolType: 'HTTP' });
  const ApiId = made.ApiId!;
  const lambda = await f.v2.createIntegration({
    ApiId,
    IntegrationType: 'AWS_PROXY',
    IntegrationUri: fn.arn,
    PayloadFormatVersion: '2.0',
  });
  const http = await makeHttpIntegration(f, ApiId, address('default'));
  const unused = await makeHttpIntegration(f, ApiId, address('unused'));
  await f.v2.createRoute({
    ApiId,
    RouteKey: 'GET /one',
    AuthorizationType: 'NONE',
    Target: `integrations/${lambda.IntegrationId!}`,
  });
  await f.v2.createRoute({
    ApiId,
    RouteKey: '$default',
    AuthorizationType: 'AWS_IAM',
    Target: `integrations/${http}`,
  });
  await f.v2.createStage({ ApiId, StageName: '$default', AutoDeploy: true });
  await f.v2.createStage({ ApiId, StageName: 'dev', AutoDeploy: false });
  const ws = await makeWebSocketApi(f, `${f.prefix}-ws`);

  const api = await f.v2.getApi({ ApiId });
  const endpoint = api.ApiEndpoint!;
  expect(endpoint).toMatch(/\S/);
  const routes = (await f.v2.getRoutes({ ApiId })).Items!;
  const integrations = (await f.v2.getIntegrations({ ApiId })).Items!;
  const reported = (id: string) => integrations.find((integration) => integration.IntegrationId === id)!;
  // Each route's authorization as the emulator reports it; the two differ, so a column that shows one value for
  // every route does not pass.
  const authorization = (key: string) => routes.find((route) => route.RouteKey === key)!.AuthorizationType!;
  expect(authorization('GET /one')).toBe('NONE');
  expect(authorization('$default')).toBe('AWS_IAM');

  await page.goto(v2ApiPath(ApiId));
  await expect(pageHeading(page)).toHaveText(api.Name!);
  await expectPairs(containerOf(page, 'Details'), [
    ['Name', api.Name!],
    ['ID', ApiId],
    ['Protocol', 'HTTP'],
    ['Description', '-'],
    ['API endpoint', endpoint],
    ['Creation time', dateText(api.CreatedDate!)],
  ]);
  const parts = await partsRead(page);

  await expect(rowsOf(parts.routes)).toHaveCount(2);
  await expectRow(parts.routes, 'GET /one', ['GET /one', authorization('GET /one'), 'Lambda function', fn.arn]);
  await expectRow(parts.routes, '$default', [
    '$default',
    authorization('$default'),
    'HTTP endpoint',
    address('default'),
  ]);

  await expect(rowsOf(parts.integrations)).toHaveCount(3);
  const shownIntegration = async (id: string, target: string, format: string, usedBy: string) => {
    expect(reported(id)).toMatchObject({ IntegrationUri: target, PayloadFormatVersion: format });
    await expectRow(parts.integrations, id, [id, reported(id).IntegrationType!, target, format, usedBy]);
  };
  await shownIntegration(lambda.IntegrationId!, fn.arn, '2.0', 'GET /one');
  await shownIntegration(http, address('default'), '1.0', '$default');
  await shownIntegration(unused, address('unused'), '1.0', '-');
  expect(reported(lambda.IntegrationId!).IntegrationType).toBe('AWS_PROXY');
  expect(reported(http).IntegrationType).toBe('HTTP_PROXY');

  await expect(rowsOf(parts.stages)).toHaveCount(2);
  // The sixth cell is the stage's description (issue 680, A5): neither stage has one.
  await expectRow(parts.stages, '$default', ['$default', 'On', ANY, ANY, endpoint, '-']);
  await expectRow(parts.stages, 'dev', ['dev', 'Off', ANY, ANY, `${endpoint}/dev`, '-']);
  await expect(link(parts.routes, 'Create route')).toBeVisible();
  await expect(button(parts.stages, 'Create stage')).toBeVisible();

  await page.goto(v2ApiPath(ws.ApiId!));
  await expect(pageHeading(page)).toHaveText(ws.Name!);
  await expect.poll(() => pairValue(containerOf(page, 'Details'), 'Protocol')).toBe('WebSocket');
  const wsParts = await partsRead(page);
  await expectNamed(wsParts.routes, '$connect', 1);
  await expectNamed(wsParts.stages, 'prod', 1);
  await expect(link(page, 'Create route')).toHaveCount(0);
  await expect(button(page, 'Create route')).toHaveCount(0);
  await expect(button(page, 'Create stage')).toHaveCount(0);
  await expect(button(page, 'Deploy')).toHaveCount(0);

  const missing = NO_SUCH_API;
  expect(await v2ApiIds(f.v2), 'GetApis lists no API of the ID opened as missing').not.toContain(missing);
  await page.goto(v2ApiPath(missing));
  await expect(pageHeading(page)).toHaveText('API not found');
  await link(page, 'View APIs').click();
  await expect(page).toHaveURL(at(APIS));
});

