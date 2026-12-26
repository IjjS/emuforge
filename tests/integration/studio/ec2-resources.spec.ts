import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import {
  button,
  chooseOption,
  confirmWith,
  dialogOf,
  expectCell,
  expectFlash,
  expectValueIs,
  field,
  items,
  LAUNCH,
  LAUNCH_PATH,
  open,
  selectRow,
  tableOf,
  tile,
  restingInstance,
  studioState,
} from './services/ec2/ec2';
import { held } from './services/ec2/ec2-requests';
import { required, resources, value, paged } from './services/ec2/resources';
import { chooseSource, checkInventory, createdId } from './services/ec2/resource-fields';

test('studio.ec2-launch-from-saved-template', async ({ ctx, page }) => {
  await startStack(ctx);
  const r = await resources(ctx);
  const state = await studioState(ctx);
  const external = await r.save(r.prefix + '-external');
  const name = r.prefix + '-new',
    image = r.world.image,
    type = r.world.type;
  const path = '/aws/ec2/launch-templates',
    title = 'Launch templates',
    column = 'Launch template ID',
    create = 'Create launch template';
  const main = page.getByRole('main'),
    table = tableOf(main, title);
  await open(page, path, title);
  await checkInventory(table, column, external);
  const inventory = async () => (await r.templates()).map((row) => value(row, 'launchTemplateId')).sort();
  const baseline = await inventory();
  expect(baseline).toContain(external);
  await main.getByRole('link', { name: create }).click(ACTION);
  await field(main, 'Template name').getByRole('textbox').fill(name, ACTION);
  await chooseOption(field(main, 'Image'), image.id, image.name.slice(1, -1));
  await chooseOption(field(main, 'Instance type - optional'), type, type);
  await button(main, create).click(ACTION);
  await expectFlash(page, 'success', 'Created launch template');
  const id = r.template(
    required(
      value(
        (await r.templates()).find((n) => value(n, 'launchTemplateName') === name),
        'launchTemplateId',
      ),
    ),
  );
  await expectCell(table, column, id, 'Name', name);
  await expectFlash(page, 'success', id);
  const v = await r.version(id);
  expect(value(v, 'launchTemplateData', 'imageId')).toBe(image.id);
  expect(value(v, 'launchTemplateData', 'instanceType')).toBe(type);
  await open(page, LAUNCH_PATH, LAUNCH);
  await tile(main, 'template').check(ACTION);
  await chooseOption(field(main, 'Launch template'), id);
  await expectValueIs(page, 'Version number', required(value(v, 'versionNumber')));
  await expectValueIs(page, 'Image ID', image.id);
  await expectValueIs(page, 'Instance type', type);

  const launched: string[] = [];
  ctx.own({
    dispose: async () => {
      for (const i of launched) await r.transition(i, 'TerminateInstances');
    },
  });
  await button(main, LAUNCH).click(ACTION);
  await expectFlash(page, 'success', 'Launched instance');
  launched.push(required(new URL(page.url()).pathname.split('/').at(-1)));
  const instance = launched[0]!;
  await expectValueIs(page, 'Instance ID', instance);
  const live = await restingInstance(ctx, r.port, instance);
  expect(live).toMatchObject({ imageId: image.id, type });
  expect(state.availability('terminate', live!.state).available).toBe(true);
  await open(page, path, title);
  await expectCell(table, column, id, 'Name', name);
  await selectRow(table, column, id);
  await button(table, 'Delete launch template').click(ACTION);
  await confirmWith(page, id, 'Delete launch template');
  await checkInventory(table, column, external, id);
  expect(await inventory()).toEqual(baseline);
  r.templateIds.delete(id);
  expect((await held(ctx, r.port, instance)).state).toBe(live!.state);
});

test('studio.ec2-manage-elastic-ip', async ({ ctx, page }) => {
  await startStack(ctx);
  const r = await resources(ctx);
  const external = await r.allocate(),
    instance = await r.instance('target');
  const title = 'Elastic IP addresses',
    column = 'Allocation ID',
    allocate = 'Allocate Elastic IP address';
  const main = page.getByRole('main'),
    table = tableOf(main, title);
  await open(page, '/aws/ec2/addresses', title);
  await checkInventory(table, column, external);
  const inventory = async () => (await r.addresses()).map((row) => value(row, 'allocationId')).sort();
  const baseline = await inventory();
  expect(baseline).toContain(external);
  await main.getByRole('link', { name: allocate }).click(ACTION);
  await button(main, allocate).click(ACTION);
  await expectFlash(page, 'success', 'Allocated');
  const id = await createdId(page, /Allocated [^()]+ \(([^()]+)\)\./);
  expect(baseline).not.toContain(id);
  r.address(id);
  const made = (await r.addresses()).find((a) => value(a, 'allocationId') === id);
  const ip = required(value(made, 'publicIp'));
  const read = async () => (await r.addresses()).find((a) => value(a, 'allocationId') === id);
  await expectCell(table, column, id, 'Public IP address', ip);
  await expectFlash(page, 'success', id, ip);
  const pages: string[][] = [];
  let token: string | undefined;
  do {
    const raw = await r.direct('DescribeInstances', paged(50, token));
    pages.push(
      items(raw, 'reservationSet')
        .flatMap((x) => items(x, 'instancesSet'))
        .map((x) => required(value(x, 'instanceId'))),
    );
    token = value(raw, 'nextToken');
  } while (token && pages.length < 400 && !pages.at(-1)!.includes(instance));
  await selectRow(table, column, id);
  await button(table, 'Associate address').click(ACTION);
  const dialog = dialogOf(page);
  await chooseSource(field(dialog, 'Instance'), instance, pages);
  await button(dialog, 'Associate address').click(ACTION);
  await expectCell(table, column, id, 'Instance ID', instance);
  const bound = await read();
  expect(value(bound, 'instanceId')).toBe(instance);
  await expectCell(table, column, id, 'Association ID', required(value(bound, 'associationId')));
  expect((await held(ctx, r.port, instance)).publicIp).toBe(ip);
  await button(table, 'Disassociate address').click(ACTION);
  await button(dialog, 'Disassociate address').click(ACTION);
  await expectCell(table, column, id, 'Instance ID', '-');
  await expectCell(table, column, id, 'Association ID', '-');
  const free = await read();
  expect(value(free, 'publicIp')).toBe(ip);
  expect(value(free, 'instanceId')).toBeUndefined();
  expect(value(free, 'associationId')).toBeUndefined();
  expect((await held(ctx, r.port, instance)).publicIp).not.toBe(ip);
  await button(table, 'Release address').click(ACTION);
  await confirmWith(page, id, 'Release address');
  await checkInventory(table, column, external, id);
  expect(await inventory()).toEqual(baseline);
});

test('studio.ec2-manage-own-snapshot', async ({ ctx, page }) => {
  await startStack(ctx);
  const r = await resources(ctx);
  const volume = await r.volume(),
    external = await r.snap(volume);
  await r.completed([external]);
  const title = 'Snapshots',
    column = 'Snapshot ID',
    create = 'Create snapshot';
  const main = page.getByRole('main'),
    table = tableOf(main, title);
  await open(page, '/aws/ec2/snapshots', title);
  await checkInventory(table, column, external);
  const inventory = async () => (await r.snapshots()).map((row) => value(row, 'snapshotId')).sort();
  const baseline = await inventory();
  expect(baseline).toContain(external);
  await main.getByRole('link', { name: create }).click(ACTION);
  await chooseOption(field(main, 'Volume'), volume);
  await button(main, create).click(ACTION);
  await expectFlash(page, 'success', 'Created snapshot');
  const id = await createdId(page, /Created snapshot (\S+)\./);
  expect(baseline).not.toContain(id);
  r.snapshot(id);
  const row = (await r.snapshots()).find((n) => value(n, 'snapshotId') === id);
  expect(value(row, 'volumeId')).toBe(volume);
  await expectFlash(page, 'success', id);
  await expectCell(table, column, id, 'Source volume ID', volume);
  await r.completed([id]);
  await selectRow(table, column, id);
  await button(table, 'Delete snapshot').click(ACTION);
  await confirmWith(page, id, 'Delete snapshot');
  await checkInventory(table, column, external, id);
  expect(await inventory()).toEqual(baseline);
  r.snapshotSet.delete(id);
});
