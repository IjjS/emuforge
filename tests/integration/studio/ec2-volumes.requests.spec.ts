// Request checks of EC2's volumes (issue 740, test-criteria.md, "Request scenarios of EC2"): the request functions
// the volume screens call, each with the input its caller gives it, and the emulator asked directly what it holds.
// A volume is waited for through Studio's own `attachmentChangeConfirmed` of what `getVolume` gives; the page size and
// the type a form starts with are Studio's own, read from its modules.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { STATE_BOUND_MS } from './services/ec2/ec2';
import {
  ec2Api,
  everyPage,
  idNotHeld,
  instanceAtRest,
  makeKey,
  makeSnapshot,
  makeVolume,
  ownVolumes,
  seeded,
  volumeDirect,
  type Api,
  type AttachmentTarget,
  type DirectVolume,
  type StudioVolume,
} from './services/ec2/ec2-requests';

const DEVICE = '/dev/sdf';
/** A target no volume is attached to: with it, a confirmed detachment is a volume that is free. */
const NO_TARGET: AttachmentTarget = { instanceId: '', device: '' };

/** `getVolume` of `id`, repeated until Studio's `attachmentChangeConfirmed` is true for `action` on `target`. */
async function confirmed(
  api: Api,
  endpoint: string,
  signal: AbortSignal,
  id: string,
  action: 'attach' | 'detach',
  target: AttachmentTarget,
): Promise<StudioVolume> {
  const found = await waitFor(STATE_BOUND_MS, async () => {
    const read = await api.getVolume(endpoint, id, signal);
    return read.found && api.attachmentChangeConfirmed(read.volume, { action, target }) ? read.volume : undefined;
  });
  if (found === undefined) throw new Error(`getVolume of ${id} did not come to confirm the ${action}`);
  return found;
}

function rowOf(volume: StudioVolume) {
  return {
    size: volume.size === undefined ? undefined : String(volume.size),
    type: volume.type,
    zone: volume.zone,
    state: volume.state,
  };
}

function rowOfDirect(volume: DirectVolume | null) {
  return { size: volume?.size, type: volume?.type, zone: volume?.zone, state: volume?.state };
}

test('studio.ec2-request-volumes', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const volumes = ownVolumes(ctx, ctx.emulatorPort);
  const { port, prefix, seed, world } = await seeded(ctx, 'rqvols');
  volumes.noteBootVolumes(prefix);
  const api = await ec2Api(studio);
  const [zone, otherZone] = Object.keys(world.subnet);
  if (zone === undefined || otherZone === undefined)
    throw new EnvError('the emulator has fewer than two zones with a default subnet');
  const free = (id: string) => confirmed(api, studio.endpoint, studio.signal, id, 'detach', NO_TARGET);

  // 26 volumes; the first of a size the check chose, with a snapshot; a key; an instance at rest in the zone.
  const SIZE = 3;
  const given: string[] = [];
  for (let index = 0; index < 26; index++) {
    const id = await makeVolume(ctx, port, { AvailabilityZone: zone, Size: String(index === 0 ? SIZE : 1) });
    volumes.ids.push(id);
    given.push(id);
  }
  await free(given[0]!);
  const snapshot = await makeSnapshot(ctx, port, given[0]!);
  const key = await makeKey(ctx, port);
  const instance = await seed.instance({ name: `${prefix}-i`, subnetId: world.subnet[zone]! });
  await instanceAtRest(ctx, port, api, instance);
  for (const id of given) await free(id);

  // The list, to its end.
  const firstPage = await api.listVolumes(studio.endpoint, undefined, studio.signal);
  expect(firstPage.next, 'the first page of listVolumes gives a token').toBeTruthy();
  expect(firstPage.items.length, 'and holds a page').toBe(api.VOLUMES_PAGE_SIZE);
  const all = await everyPage((token) =>
    api.listVolumes(studio.endpoint, token, studio.signal).then((page) => ({ items: page.items, next: page.next })),
  );
  for (const id of given) {
    const rows = all.filter((each) => each.id === id);
    expect(rows.length, `listVolumes holds ${id} once`).toBe(1);
    expect(rowOf(rows[0]!), `the row of ${id} as the emulator reports it`).toEqual(
      rowOfDirect(await volumeDirect(ctx, port, id)),
    );
  }

  // One volume; an ID not held.
  const read = await api.getVolume(studio.endpoint, given[1]!, studio.signal);
  if (!read.found) throw new Error(`getVolume of ${given[1]!}: not found`);
  expect(rowOf(read.volume), 'getVolume, as the emulator reports the volume').toEqual(
    rowOfDirect(await volumeDirect(ctx, port, given[1]!)),
  );
  expect(read.volume.attachments, 'with no attachment').toEqual([]);
  const absent = idNotHeld(given[0]!);
  expect(await volumeDirect(ctx, port, absent), 'the emulator holds no volume of the ID').toBeNull();
  expect(await api.getVolume(studio.endpoint, absent, studio.signal), 'getVolume of an ID not held').toEqual({
    found: false,
  });

  // The snapshot and the size check of the form (M10).
  const snapshots = await everyPage((token) =>
    api
      .listVolumeSnapshots(studio.endpoint, token, studio.signal)
      .then((page) => ({ items: page.items, next: page.next })),
  );
  const listed = snapshots.find((each) => each.id === snapshot);
  expect(listed?.size, 'listVolumeSnapshots holds the snapshot with the size chosen').toBe(SIZE);
  const settings = (size: number) => ({ ...api.DEFAULT_VOLUME_SETTINGS, size: String(size) });
  expect(
    api.checkVolumeSettings(settings(SIZE - 1), listed?.size).errors.size,
    'checkVolumeSettings refuses a smaller size than the snapshot',
  ).toBeTruthy();
  expect(api.checkVolumeSettings(settings(SIZE), listed?.size).errors.size, 'and accepts that size').toBeUndefined();

  // The instances a volume of a zone may be attached to.
  const instancesOf = async (where: string) =>
    (
      await everyPage((token) =>
        api
          .listVolumeInstances(studio.endpoint, where, token, studio.signal)
          .then((page) => ({ items: page.items, next: page.next })),
      )
    ).map((each) => each.id);
  expect(await instancesOf(zone), "listVolumeInstances of the instance's zone holds it").toContain(instance);
  expect(await instancesOf(otherZone), 'and of another zone does not').not.toContain(instance);

  // Created through Studio.
  const type = api.DEFAULT_VOLUME_SETTINGS.type;
  const create = async (volume: Parameters<Api['createVolume']>[1]) => {
    const id = await api.createVolume(studio.endpoint, volume, studio.signal);
    volumes.ids.push(id);
    const direct = await volumeDirect(ctx, port, id);
    if (direct === null) throw new Error(`the emulator reports no volume ${id} after createVolume`);
    return direct;
  };
  const plain = await create({ zone, size: 2, type });
  expect(
    { zone: plain.zone, size: plain.size, type: plain.type },
    'a zone, a size and the starting type, directly',
  ).toEqual({
    zone,
    size: '2',
    type,
  });
  const fast = await create({ zone, size: 4, type: 'io1', iops: 100 });
  expect({ type: fast.type, iops: fast.iops }, 'a type that takes IOPS and a number of them, directly').toEqual({
    type: 'io1',
    iops: '100',
  });
  const restored = await create({ zone, type, snapshotId: snapshot });
  expect({ snapshotId: restored.snapshotId, size: restored.size }, 'with the snapshot, directly').toEqual({
    snapshotId: snapshot,
    size: String(SIZE),
  });
  const encrypted = await create({ zone, size: 1, type, encrypted: true, kmsKeyId: key.arn });
  expect(encrypted.encrypted, 'encrypted, directly').toBe('true');
  expect(encrypted.kmsKeyId ?? '', 'with the key, directly').toContain(key.id);

  // Deleted.
  await free(plain.id);
  await api.deleteVolume(studio.endpoint, plain.id, studio.signal);
  const gone = await waitFor(STATE_BOUND_MS, async () =>
    (await volumeDirect(ctx, port, plain.id)) === null ? true : undefined,
  );
  expect(gone, 'the emulator reports no such volume').toBe(true);
});

test('studio.ec2-request-attach-and-detach-a-volume', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const volumes = ownVolumes(ctx, ctx.emulatorPort);
  const { port, prefix, seed, world } = await seeded(ctx, 'rqattach');
  volumes.noteBootVolumes(prefix);
  const api = await ec2Api(studio);
  const zone = Object.keys(world.subnet)[0];
  if (zone === undefined) throw new EnvError('the emulator has no zone with a default subnet');
  const instance = await seed.instance({ name: `${prefix}-i`, subnetId: world.subnet[zone]! });
  await instanceAtRest(ctx, port, api, instance);
  const id = await makeVolume(ctx, port, { AvailabilityZone: zone, Size: '1' });
  volumes.ids.push(id);
  await confirmed(api, studio.endpoint, studio.signal, id, 'detach', NO_TARGET);
  const target = { instanceId: instance, device: DEVICE };

  // Attached (M14).
  await api.attachVolume(studio.endpoint, id, target, studio.signal);
  await confirmed(api, studio.endpoint, studio.signal, id, 'attach', target);
  expect(
    (await volumeDirect(ctx, port, id))?.attachments,
    'attached to that instance at that device, directly',
  ).toEqual([target]);

  // Detached (M14).
  await api.detachVolume(studio.endpoint, id, target, studio.signal);
  await confirmed(api, studio.endpoint, studio.signal, id, 'detach', target);
  expect((await volumeDirect(ctx, port, id))?.attachments, 'no attachment, directly').toEqual([]);
});
