import type { Page } from '@playwright/test';
import { expect, startStack, test, type Ctx } from './support';
import { connectedAt, expectLine, LINE_CHANGE_BOUND_MS, notStartedOn } from './support/aws-area';
import { markPage, stillSamePage } from './support/home';
import { getFunctionDirect } from './services/lambda/lambda';
import { functionPage } from './services/lambda/lambda-page';
import { openOnTest } from './services/lambda/lambda-tasks';
import {
  chooseTarget,
  compareInvocation,
  createAlias,
  submitDialog,
  expectPublished,
  targetTrigger,
  headerAction,
  inCollection,
  mapping,
  openAliasAction,
  openReleases,
  releaseFunction,
  success,
  tableParts,
} from './services/lambda/lambda-releases';

test('studio.lambda-publishes-function-version', async ({ ctx, page }) => {
  const { emulatorPort } = await startStack(ctx);
  const fn = await releaseFunction(ctx, emulatorPort, 'rel-publish');
  // The one version the emulator lists before any is published: the editable one, by the name the emulator gives.
  const before = await fn.versions();
  expect(before).toHaveLength(1);
  await openReleases(page, fn.name);
  await expect(inCollection(page, 'Versions', tableParts.findRows())).toHaveCount(1);
  await expect(inCollection(page, 'Versions', tableParts.findBodyCell(1, 1))).toHaveText(before[0]);
  await expect(inCollection(page, 'Versions', tableParts.findBodyCell(1, 2))).toHaveText('Editable');
  await expect(inCollection(page, 'Aliases', tableParts.findHeaderSlot())).toContainText(
    'Publish a version before creating an alias.',
  );
  await inCollection(page, 'Versions', headerAction).click();
  await expect(success(page)).toBeVisible();
  const versions = await fn.versions();
  const published = versions.filter((v) => !before.includes(v));
  expect(published).toHaveLength(1);
  const number = published[0];
  await expect(success(page)).toContainText(`Published version ${number}.`);
  await expectPublished(page, number);
  expect((await fn.invoke(number, {})).payload).toEqual({ marker: 'first-release', event: {} });
});

test('studio.lambda-manages-function-alias', async ({ ctx, page }) => {
  const { emulatorPort } = await startStack(ctx);
  const fn = await releaseFunction(ctx, emulatorPort, 'rel-manage');
  const { first, second } = await fn.publishTwo();
  await openReleases(page, fn.name);
  await createAlias(page, first);
  await expect(success(page)).toContainText(`Created alias live to version ${first}.`);
  await mapping(page, first);
  expect(await fn.aliases()).toEqual([{ Name: 'live', FunctionVersion: first }]);
  await openAliasAction(page, 'UpdateAlias');
  await chooseTarget(page, second, true);
  await submitDialog(page, 'Save changes');
  await expect(success(page)).toContainText(`Updated alias live to version ${second}.`);
  await mapping(page, second);
  expect(await fn.aliases()).toEqual([{ Name: 'live', FunctionVersion: second }]);
  await openAliasAction(page, 'DeleteAlias');
  await submitDialog(page, 'Delete alias');
  await expect(success(page)).toContainText('Deleted alias live.');
  await expect(inCollection(page, 'Aliases', tableParts.findEmptySlot())).toContainText('No aliases');
  expect(await fn.aliases()).toEqual([]);
  expect(await fn.versions()).toEqual(expect.arrayContaining([first, second]));
});

async function reconnect(ctx: Ctx, page: Page, view: 'versions' | 'test') {
  test.setTimeout(240_000);
  const { emulator } = await startStack(ctx, { ownEmulator: true });
  if (!emulator) throw Error('Missing private emulator');
  const fn = await releaseFunction(ctx, emulator.port, view === 'versions' ? 'rel-view-restart' : 'rel-test-restart');
  const version = await fn.publish();
  await fn.createAlias(version);
  if (view === 'versions') {
    await openReleases(page, fn.name);
    await mapping(page, version);
    await expectPublished(page, version);
  } else {
    await openOnTest(page, fn.name);
    await compareInvocation(page, fn, 'live', 'first-release', 'before-restart');
    await expect(targetTrigger(page)).toContainText('live');
  }
  await markPage(page);
  await emulator.stop();
  await expectLine(page, notStartedOn(emulator.port));
  await emulator.startAgain();
  await expectLine(page, connectedAt(emulator.port));
  await expect(functionPage(page, fn.name).notFound).toBeVisible({ timeout: 2 * LINE_CHANGE_BOUND_MS });
  await expect(page.getByRole('table', { name: 'Versions', exact: true })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Aliases', exact: true })).toHaveCount(0);
  if (view === 'test') await expect(targetTrigger(page)).toHaveCount(0);
  await expect(page.getByText('Submitted target live', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/before-restart/)).toHaveCount(0);
  expect((await getFunctionDirect(ctx, emulator.port, fn.name)).found).toBe(false);
  expect(await stillSamePage(page)).toBe(true);
}

test('studio.lambda-release-view-reconnects', async ({ ctx, page }) => reconnect(ctx, page, 'versions'));
test('studio.lambda-release-test-reconnects', async ({ ctx, page }) => reconnect(ctx, page, 'test'));
