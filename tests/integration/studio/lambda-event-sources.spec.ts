import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import { expect, test } from './support';
import { getFunctionDirect } from './services/lambda/lambda';
import { submitDialog, success } from './services/lambda/lambda-releases';
import { action, addSource, errorFlash, eventFixture, openSources, settledList } from './services/lambda/lambda-event-sources';

const directWait = { timeout: 30_000 };

test('studio.lambda-event-source-role-refused', async ({ ctx, page }) => {
  const f = await eventFixture(ctx, 'esm-refused', false);
  // What the emulator gives the same request asked directly; it is refused, so it changes nothing.
  const refusal = await f.refusal(f.fn.name);
  await openSources(page, f.fn.name);
  await addSource(page, f.arn);
  await expect(errorFlash(page)).toContainText(refusal.code);
  await expect(errorFlash(page)).toContainText(refusal.message);
  await expect(errorFlash(page)).toContainText('Check the function execution role’s permissions for this source.');
  expect(await f.mappings(f.fn.name)).toEqual([]);
});

test('studio.lambda-event-source-lifecycle', async ({ ctx, page }) => {
  const f = await eventFixture(ctx, 'esm-life');
  const peer = await f.makeFunction('peer');
  const targetId = await f.connect(f.fn.name);
  const peerId = await f.connect(peer.name);
  const shown = async (name: string) =>
    (await f.mappings(name)).map(({ UUID, FunctionArn, EventSourceArn, State }) => ({ UUID, FunctionArn, EventSourceArn, State }));
  const peerBefore = await shown(peer.name);
  expect(peerBefore.map((row) => row.UUID)).toEqual([peerId]);
  // The state the emulator reports directly for the one mapping of the function.
  const reported = async () => {
    const rows = await shown(f.fn.name);
    expect(rows.map((row) => row.UUID)).toEqual([targetId]);
    return rows[0].State;
  };

  await openSources(page, f.fn.name);
  const before = await settledList(page, f.fn.name, f.arn, 'Disable');
  expect(before?.State).toBe(await reported());

  await action(page, 'Disable').click();
  await expect(success(page)).toContainText('Requested disabling');
  const disabled = await settledList(page, f.fn.name, f.arn, 'Enable');
  expect(disabled?.State).toBe(await reported());
  expect(disabled?.State).not.toBe(before?.State);
  expect(await shown(peer.name)).toEqual(peerBefore);

  await action(page, 'Enable').click();
  await expect(success(page)).toContainText('Requested enabling');
  const enabled = await settledList(page, f.fn.name, f.arn, 'Disable');
  expect(enabled?.State).toBe(await reported());
  expect(enabled?.State).toBe(before?.State);
  expect(await shown(peer.name)).toEqual(peerBefore);

  await action(page, 'Delete').click();
  await expect(page.locator(createWrapper().findModal().findContent().toSelector())).toContainText(f.arn);
  await submitDialog(page, 'Delete');
  await expect(success(page)).toContainText('Requested deletion');
  await settledList(page, f.fn.name, f.arn, 'absent');
  await expect.poll(() => f.mappings(f.fn.name), directWait).toEqual([]);
  expect(await shown(peer.name)).toEqual(peerBefore);
  expect(await f.queueArn()).toBe(f.arn);
  for (const name of [f.fn.name, peer.name]) expect((await getFunctionDirect(ctx, f.port, name)).found).toBe(true);
});
