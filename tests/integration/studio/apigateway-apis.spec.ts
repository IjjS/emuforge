// API Gateway's APIs list, Create API and the list's delete (issue 69, tasks 1, 3 and 5), on the run's emulator.
//
// `studio.apigateway-apis-made-outside-are-listed`, `studio.apigateway-create-rest-and-http-apis`,
// `studio.apigateway-delete-apis-from-the-list`, and, of issue 680 (test-criteria/apigateway.md),
// `studio.apigateway-create-rest-api-copied-and-tagged`: a REST API created as a copy of one made outside.
// The file's other check was moved to request checks and unit tests (issue 741).

import { expect, test } from './support';
import { ABOUT_CONTROL, crumbs } from './support/aws-area';
import { addTag, formField, openSelect, triggerOf } from './support/form-choices';
import { SEOUL } from './support/service-screens';
import {
  APIS,
  apisRead,
  at,
  button,
  cellOf,
  confirmDeleteApi,
  containerOf,
  CREATE_API,
  dateText,
  dialog,
  dialogContent,
  expectPairs,
  expectResult,
  expectRow,
  fixture,
  link,
  pageHeading,
  resourceOf,
  restApiPath,
  expectNamed,
  alertIn,
  selectRow,
  sel,
  tableOf,
  textbox,
  ui,
  v2ApiPath,
  warnings,
  restApiIds,
  v2ApiIds,
} from './services/apigateway/apigateway';

test.use({ timezoneId: SEOUL.timeZone });

/** The selection cell of a row: Cloudscape's own, whatever it holds. */

test('studio.apigateway-apis-made-outside-are-listed', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const rest = await f.rest.createRestApi({
    name: `${f.prefix}-rest`,
    description: `${f.prefix} a REST API made outside`,
    endpointConfiguration: { types: ['REGIONAL'] },
  });
  const http = await f.v2.createApi({ Name: `${f.prefix}-http`, ProtocolType: 'HTTP' });
  const ws = await f.v2.createApi({
    Name: `${f.prefix}-ws`,
    ProtocolType: 'WEBSOCKET',
    RouteSelectionExpression: '$request.body.action',
    Description: `${f.prefix} a WebSocket API made outside`,
  });

  await page.goto(APIS);
  const list = await apisRead(page);
  await expectRow(list, rest.name!, [
    rest.name!,
    rest.id!,
    'REST',
    rest.description!,
    dateText(rest.createdDate!),
    'Regional',
  ]);
  await expectRow(list, http.Name!, [http.Name!, http.ApiId!, 'HTTP', '-', dateText(http.CreatedDate!), '-']);
  await expectRow(list, ws.Name!, [
    ws.Name!,
    ws.ApiId!,
    'WebSocket',
    ws.Description!,
    dateText(ws.CreatedDate!),
    '-',
  ]);

  expect(await crumbs(page)).toEqual(['EmuForge', 'AWS', 'API Gateway', 'APIs']);
  const notice = page.getByRole('region', { name: 'Local emulator notice' });
  await expect(notice).toContainText('These APIs are in your local emulator');
  await button(notice, 'Close the local emulator notice').click();
  await expect(notice).toBeHidden();
  await button(page, ABOUT_CONTROL).click();
  await expect(notice).toContainText('These APIs are in your local emulator');

  await link(await cellOf(list, rest.name!, 1), rest.name!).click();
  await expect(page).toHaveURL(at(restApiPath(rest.id!)));
  await expect(pageHeading(page)).toHaveText(rest.name!);

  await page.goto(APIS);
  await link(await cellOf(await apisRead(page), http.Name!, 1), http.Name!).click();
  await expect(page).toHaveURL(at(v2ApiPath(http.ApiId!)));
  await expect(pageHeading(page)).toHaveText(http.Name!);
});

test('studio.apigateway-create-rest-and-http-apis', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const restName = `${f.prefix}-new-rest`;
  const httpName = `${f.prefix}-new-http`;
  const description = `${f.prefix} made in Studio`;
  const tile = (value: string) => page.locator(sel(ui.findTiles().findInputByValue(value)));
  const radio = (value: string) => page.locator(sel(ui.findRadioGroup().findInputByValue(value)));

  await page.goto(CREATE_API);
  await tile('REST').check();
  await textbox(page, 'Name').fill(restName);
  await textbox(page, 'Description').fill(description);
  await radio('REGIONAL').check();
  await button(page, 'Create API').click();
  await expectResult(page, `API ${restName} created.`);
  const madeRest = (await f.rest.getRestApis({ limit: 500 })).items!.filter((api) => api.name === restName);
  expect(madeRest).toHaveLength(1);
  expect(madeRest[0]).toMatchObject({ description, endpointConfiguration: { types: ['REGIONAL'] } });
  await expect(page).toHaveURL(at(restApiPath(madeRest[0]!.id!)));
  await expect(pageHeading(page)).toHaveText(restName);
  await expectPairs(containerOf(page, 'Details'), [
    ['Name', restName],
    ['ID', madeRest[0]!.id!],
    ['Endpoint type', 'Regional'],
    ['Description', description],
    ['Creation time', dateText(madeRest[0]!.createdDate!)],
  ]);

  await page.goto(CREATE_API);
  await tile('HTTP').check();
  await textbox(page, 'Name').fill(httpName);
  await expect(radio('create')).toBeChecked();
  await button(page, 'Create API').click();
  await expectResult(page, `API ${httpName} created.`);
  await expect(warnings(page)).toHaveCount(0);
  const madeHttp = (await f.v2.getApis({ MaxResults: '100' })).Items!.filter((api) => api.Name === httpName);
  expect(madeHttp).toHaveLength(1);
  expect(madeHttp[0]!.ProtocolType).toBe('HTTP');
  await expect(page).toHaveURL(at(v2ApiPath(madeHttp[0]!.ApiId!)));
  const stages = (await f.v2.getStages({ ApiId: madeHttp[0]!.ApiId! })).Items!;
  expect(stages.map((stage) => [stage.StageName, stage.AutoDeploy])).toEqual([['$default', true]]);
  await expect(await cellOf(tableOf(page, 'Stages'), '$default', 2)).toHaveText('On');
});

test('studio.apigateway-create-rest-api-copied-and-tagged', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  // Given, made outside: a REST API with a resource under its root and a method on the root.
  const source = await f.rest.createRestApi({ name: `${f.prefix}-source` });
  const root = (await f.rest.getResources({ restApiId: source.id! })).items![0]!.id!;
  await f.rest.createResource({ restApiId: source.id!, parentId: root, pathPart: 'items' });
  await f.rest.putMethod({ restApiId: source.id!, resourceId: root, httpMethod: 'GET', authorizationType: 'NONE' });
  /** The resource paths of an API with the methods of each, as a direct `GetResources` reports them. */
  const served = async (restApiId: string) =>
    ((await f.rest.getResources({ restApiId, limit: 500, embed: ['methods'] })).items ?? [])
      .map((resource) => ({ path: resource.path, methods: Object.keys(resource.resourceMethods ?? {}).sort() }))
      .sort((a, b) => ((a.path ?? '') < (b.path ?? '') ? -1 : 1));
  const tile = (value: string) => page.locator(sel(ui.findTiles().findInputByValue(value)));
  const main = page.getByRole('main');
  const copyFrom = formField(main, 'Copy from');

  // On Create API, with REST chosen, "Copy from" offers that API, described by its id.
  await page.goto(CREATE_API);
  await tile('REST').check();
  const list = await openSelect(copyFrom);
  await list.loadUntil(source.id!);
  await list.expectOption(source.id!, source.name!, source.id!);

  // The developer chooses it, gives a name and one tag, and creates the API.
  await list.choose(source.id!);
  await expect(triggerOf(copyFrom), '"Copy from" shows the chosen API').toContainText(source.name!);
  const name = `${f.prefix}-copy`;
  await textbox(page, 'Name').fill(name);
  await addTag(main, 'team', 'checks');
  await button(page, 'Create API').click();
  await expectResult(page, `API ${name} created.`);
  const made = (await f.rest.getRestApis({ limit: 500 })).items!.filter((api) => api.name === name);
  expect(made, 'the emulator holds one API of that name').toHaveLength(1);
  const id = made[0]!.id!;
  await expect(page).toHaveURL(at(restApiPath(id)));
  await expect(pageHeading(page)).toHaveText(name);
  await expect(resourceOf(page, '/items'), 'the page shows the copied resource').toHaveCount(1);

  const sourceServes = await served(source.id!);
  expect(sourceServes, 'the source serves its root with a method and the resource under it').toEqual([
    { path: '/', methods: ['GET'] },
    { path: '/items', methods: [] },
  ]);
  expect(await served(id), "the new API's resource paths and methods are the source's").toEqual(sourceServes);
  expect((await f.rest.getRestApi({ restApiId: id })).tags, 'and the emulator reports the tag').toEqual({
    team: 'checks',
  });
});

test('studio.apigateway-delete-apis-from-the-list', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const rest = await f.rest.createRestApi({ name: `${f.prefix}-del-rest` });
  const root = (await f.rest.getResources({ restApiId: rest.id! })).items![0]!.id!;
  await f.rest.putMethod({ restApiId: rest.id!, resourceId: root, httpMethod: 'GET', authorizationType: 'NONE' });
  await f.rest.putIntegration({ restApiId: rest.id!, resourceId: root, httpMethod: 'GET', type: 'MOCK' });
  await f.rest.createDeployment({ restApiId: rest.id!, stageName: 'dev' });
  const http = await f.v2.createApi({ Name: `${f.prefix}-del-http`, ProtocolType: 'HTTP' });
  const gone = await f.rest.createRestApi({ name: `${f.prefix}-gone` });

  await page.goto(APIS);
  const list = await apisRead(page);

  await selectRow(list, rest.name!);
  await confirmDeleteApi(page, rest.name!);
  await expect(dialog(page)).toBeHidden();
  await expectResult(page, `API ${rest.name!} deleted.`);
  await expectNamed(list, rest.name!, 0);
  expect(await restApiIds(f.rest), 'GetRestApis lists no API of that ID').not.toContain(rest.id);

  await expectNamed(list, http.Name!, 1);
  await selectRow(list, http.Name!);
  await confirmDeleteApi(page, http.Name!);
  await expect(dialog(page)).toBeHidden();
  await expectResult(page, `API ${http.Name!} deleted.`);
  await expectNamed(list, http.Name!, 0);
  expect(await v2ApiIds(f.v2), 'GetApis lists no API of that ID').not.toContain(http.ApiId);

  await expectNamed(list, gone.name!, 1);
  await selectRow(list, gone.name!);
  await button(page, 'Delete').click();
  await expect(dialog(page)).toBeVisible();
  await f.rest.deleteRestApi({ restApiId: gone.id! });
  const reason = await f.rest.deleteRestApi({ restApiId: gone.id! }).then(
    () => {
      throw new Error('the emulator deleted the same REST API twice');
    },
    (e: Error) => e.message,
  );
  await dialogContent(page).getByRole('textbox').fill(gone.name!);
  await button(dialog(page), 'Delete').click();
  const refusal = alertIn(dialogContent(page));
  await expect(refusal).toContainText('DeleteRestApi');
  await expect(refusal).toContainText(reason);
  await expect(dialog(page)).toBeVisible();
});
