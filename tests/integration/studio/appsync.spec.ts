import { expect, startStack, test } from './support';
import { connectedAt, expectLine, notStartedOn } from './support/aws-area';
import { addTag, formField } from './support/form-choices';
import { given, remaining } from './services/appsync/direct';
import {
  button,
  choose,
  detail,
  empty,
  list,
  listed,
  main,
  modal,
  nameField,
  renderedTags,
  rows,
  success,
} from './services/appsync/screen';

test('studio.appsync-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const standalone = await g.seed();
  const merged = await g.seed({
    name: g.name,
    apiType: 'MERGED',
    authenticationType: 'AWS_IAM',
    tags: { team: 'local', env: 'dev' },
  });
  expect(merged.apiId).not.toBe(standalone.apiId);
  expect(merged.apiType).not.toBe(standalone.apiType);
  await page.goto('/aws/appsync');
  await page
    .getByRole('region', { name: 'AWS AppSync', exact: true })
    .getByRole('link', { name: 'GraphQL APIs', exact: true })
    .click();
  await listed(page, standalone);
  await (await listed(page, merged)).click();
  await detail(page, merged);
  const tags = await g.tags(merged.arn!);
  expect(tags).toEqual({ team: 'local', env: 'dev' });
  await renderedTags(page, tags);
});
test('studio.appsync-create', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const role = await g.role(),
    pool = await g.pool();
  await page.goto(list);
  await main(page).getByRole('link', { name: 'Create GraphQL API', exact: true }).click();
  await nameField(page).fill(g.name);
  await choose(page, 'API type', 'MERGED');
  await choose(page, 'Visibility', 'PRIVATE');
  await choose(page, 'Primary authentication mode', 'AMAZON_COGNITO_USER_POOLS');
  await choose(page, 'User pool', pool.userPoolId);
  await choose(page, 'Default action', 'DENY');
  await choose(page, 'Merged API execution role', role);
  await addTag(main(page), 'team', 'local');
  g.trackCreation();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/v1/apis')),
    button(main(page), 'Create GraphQL API').click(),
  ]);
  const { graphqlApi } = await response.json();
  await success(page, 'GraphQL API ' + g.name + ' created.');
  const api = await g.get(graphqlApi.apiId);
  expect(api).toMatchObject({
    apiId: graphqlApi.apiId,
    name: g.name,
    apiType: 'MERGED',
    visibility: 'PRIVATE',
    mergedApiExecutionRoleArn: role,
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { ...pool, defaultAction: 'DENY' },
  });
  await detail(page, api);
  const tags = await g.tags(api.arn!);
  expect(tags).toEqual({ team: 'local' });
  await renderedTags(page, tags);
});
test('studio.appsync-change', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const api = await g.seed(await g.populated());
  const tags = await g.tags(api.arn!);
  await page.goto(list + '/' + api.apiId);
  await main(page).getByRole('link', { name: 'Edit', exact: true }).click();
  const name = g.name + 'changed';
  await expect(nameField(page)).toHaveValue(g.name);
  await nameField(page).fill(name);
  await button(main(page), 'Save changes').click();
  await success(page, 'GraphQL API ' + api.apiId + ' updated.');
  const updated = await g.get(api.apiId!);
  expect(updated).toEqual({ ...api, name });
  expect(await g.tags(api.arn!)).toEqual(tags);
  await detail(page, updated);
  await renderedTags(page, tags);
  await page.goto(list);
  await listed(page, updated);
});
test('studio.appsync-delete', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const target = await g.seed(),
    sibling = await g.seed();
  await page.goto(list);
  await (await listed(page, target)).click();
  await detail(page, target);
  await button(main(page), 'Delete').click();
  const dialog = modal(page);
  await formField(dialog, 'Type delete to confirm.')
    .getByRole('textbox', { name: 'Type delete to confirm.', exact: true })
    .fill('delete');
  await button(dialog, 'Delete').click();
  await expect(dialog).toBeHidden();
  await success(page, 'GraphQL API ' + target.apiId + ' deleted.');
  await expect(page).toHaveURL(list);
  await listed(page, sibling);
  await expect(rows(page)).not.toContainText([target.apiId!]);
  await remaining(g, target, sibling);
});
test('studio.appsync-restart', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const emulator = stack.emulator!;
  const g = given(ctx, emulator.port);
  const api = await g.seed();
  await page.goto(list);
  await listed(page, api);
  await emulator.stop();
  g.restart();
  await expectLine(page, notStartedOn(emulator.port));
  await emulator.startAgain();
  await expectLine(page, connectedAt(emulator.port), 60000);
  expect(await given(ctx, emulator.port).list()).toEqual([]);
  await button(main(page), 'Refresh').click();
  await expect(empty(page)).toContainText('No GraphQL APIs', { timeout: 60000 });
  await expect(rows(page)).toHaveCount(0);
});
