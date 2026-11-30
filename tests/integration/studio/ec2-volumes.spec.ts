import { expect, startStack, test } from './support';
import { connectedAt, expectLine, notStartedOn } from './support/aws-area';
import { ACTION, addressOf } from './support/frame';
import {
  button,
  dialogOf,
  ec2,
  emptyOf,
  expectFlash,
  expectValueIs,
  instancePath,
  instancesDirect,
  items,
  open,
  tableOf,
} from './services/ec2/ec2';
import {
  device,
  expectAttached,
  findVolume,
  freeVolume,
  instanceOption,
  readVolume,
  seedStorage,
  submitAttachment,
  volumePath,
  volumeTable,
} from './services/ec2/volumes';

test('studio.ec2-attach-and-detach-an-external-volume', async ({ ctx, page }) => {
  const { emulatorPort: port } = await startStack(ctx);
  const { id, instance } = await seedStorage(ctx, port);
  await (await findVolume(page, id)).click(ACTION);
  const main = page.getByRole('main');
  await button(main, 'Attach volume').click(ACTION);
  await submitAttachment(page, instance);
  await expectAttached(ctx, port, page, id, instance);
  expect((await readVolume(ctx, port, id))?.attachments.map((each) => [each.instance, each.device])).toEqual([[instance, device]]);
  await tableOf(main, 'Attachments').getByRole('link', { name: instance, exact: true }).click(ACTION);
  await expect(page).toHaveURL(addressOf(instancePath(instance)));
  await volumeTable(page).getByRole('link', { name: id, exact: true }).click(ACTION);
  await expect(page).toHaveURL(addressOf(volumePath(id)));
  await button(tableOf(main, 'Attachments'), 'Detach volume').click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog).toContainText(instance);
  await expect(dialog).toContainText(device);
  await button(dialog, 'Detach volume').click(ACTION);
  // The volume is free again when Studio's own `attachmentChangeConfirmed` holds for the direct read.
  const freed = await freeVolume(ctx, port, id);
  await expectValueIs(page, 'State', freed.state ?? '');
  await expect(emptyOf(tableOf(main, 'Attachments'))).toContainText('No attachments');
  await expectFlash(page, 'success', 'Detachment requested for ' + id + '.');
  expect(freed.attachments, 'no attachment, directly').toEqual([]);
});

test('studio.ec2-volumes-follow-an-emulator-restart', async ({ ctx, page, context }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const { id, instance } = await seedStorage(ctx, port);
  await expect(await findVolume(page, id)).toBeVisible();
  const detail = await context.newPage();
  await open(detail, volumePath(id), id);
  await button(detail.getByRole('main'), 'Attach volume').click(ACTION);
  await expect(await instanceOption(detail, instance)).toBeVisible();
  await stack.emulator!.stop();
  for (const tab of [page, detail]) {
    await tab.bringToFront();
    await expectLine(tab, notStartedOn(port));
  }
  await expect(dialogOf(detail)).toHaveCount(0);
  await stack.emulator!.startAgain();
  for (const tab of [page, detail]) {
    await tab.bringToFront();
    await expectLine(tab, connectedAt(port), 60_000);
  }
  await expect(emptyOf(volumeTable(page))).toContainText('No volumes');
  await expect(detail.getByRole('main').getByText('Volume not found', { exact: true })).toBeVisible();
  const volumes = await ec2(ctx, port, 'DescribeVolumes');
  expect(volumes.status).toBe(200);
  expect(items(volumes.root, 'volumeSet')).toEqual([]);
  expect(await instancesDirect(ctx, port, {})).toEqual([]);
});
