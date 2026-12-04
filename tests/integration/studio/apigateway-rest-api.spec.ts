// A REST API's screen (issue 69, task 5): its changes and cleanup.
//
// `studio.apigateway-rest-api-changes-and-cleanup`.
// The file's other checks were moved to request checks and unit tests (issue 741).

import { expect, test } from './support';
import { SEOUL } from './support/service-screens';
import {
  button,
  expectNamed,
  confirmDelete,
  containerOf,
  dialog,
  dialogContent,
  dialogFooter,
  dialogHeader,
  expectResult,
  expectUnavailable,
  fixture,
  loadingOf,
  methodOf,
  pairValue,
  putMockMethod,
  resourceOf,
  resourcesPart,
  restApiPath,
  rootId,
  rowsOf,
  selectRow,
  tableOf,
  textbox,
} from './services/apigateway/apigateway';

test.use({ timezoneId: SEOUL.timeZone });

test('studio.apigateway-rest-api-changes-and-cleanup', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const api = await f.rest.createRestApi({ name: `${f.prefix}-clean` });
  const id = api.id!;
  const root = await rootId(f.rest, id);
  const a = await f.rest.createResource({ restApiId: id, parentId: root, pathPart: 'a' });
  await f.rest.createResource({ restApiId: id, parentId: a.id!, pathPart: 'b' });
  await putMockMethod(f.rest, id, a.id!, 'GET', '{}');
  await f.rest.createDeployment({ restApiId: id, stageName: 'dev' });
  await f.rest.createDeployment({ restApiId: id, stageName: 'old' });
  const resources = async () =>
    ((await f.rest.getResources({ restApiId: id, embed: ['methods'], limit: 500 })).items ?? []).map((resource) => ({
      path: resource.path,
      methods: Object.keys(resource.resourceMethods ?? {}),
    }));

  await page.goto(restApiPath(id));
  await expect(resourceOf(page, '/a/b')).toHaveCount(1);

  const newName = `${f.prefix}-clean2`;
  const description = `${f.prefix} edited in Studio`;
  const details = containerOf(page, 'Details');
  await button(details, 'Edit').click();
  await expect(dialogHeader(page)).toHaveText('Edit API');
  await textbox(dialogContent(page), 'Name').fill(newName);
  await textbox(dialogContent(page), 'Description').fill(description);
  await button(dialogFooter(page), 'Save').click();
  await expect(dialog(page)).toBeHidden();
  await expectResult(page, `API ${newName} updated.`);
  await expect.poll(() => pairValue(details, 'Name')).toBe(newName);
  await expect.poll(() => pairValue(details, 'Description')).toBe(description);
  expect(await f.rest.getRestApi({ restApiId: id })).toMatchObject({ name: newName, description });

  await button(methodOf(resourceOf(page, '/a'), 'GET'), 'Delete').click();
  await confirmDelete(page, 'Delete method GET /a?', 'delete');
  await expect(dialog(page)).toBeHidden();
  await expectResult(page, 'Method GET /a deleted.');
  expect(await resources()).toContainEqual({ path: '/a', methods: [] });

  await expect(resourceOf(page, '/a').getByRole('heading', { level: 4 })).toHaveCount(0);
  await button(resourceOf(page, '/a'), 'Delete').click();
  await confirmDelete(page, 'Delete resource /a?', '/a');
  await expect(dialog(page)).toBeHidden();
  await expectResult(page, 'Resource /a deleted.');
  await expect(resourceOf(page, '/a')).toHaveCount(0);
  await expect(resourceOf(page, '/a/b')).toHaveCount(0);
  await expect(resourceOf(page, '/')).toHaveCount(1);
  expect(await resources()).toEqual([{ path: '/', methods: [] }]);

  const stages = tableOf(page, 'Stages');
  await expect(loadingOf(stages)).toHaveCount(0);
  await expect(rowsOf(stages)).toHaveCount(2);
  await selectRow(stages, 'old');
  await button(stages, 'Delete').click();
  await confirmDelete(page, 'Delete stage old?', 'old');
  await expect(dialog(page)).toBeHidden();
  await expectResult(page, 'Stage old deleted.');
  await expectNamed(stages, 'old', 0);
  expect(((await f.rest.getStages({ restApiId: id })).item ?? []).map((stage) => stage.stageName)).toEqual(['dev']);

  await expectUnavailable(button(resourceOf(page, '/'), 'Delete'), 'The root resource cannot be deleted.');
  await expect(resourcesPart(page)).toBeVisible();
});

