import { queryFields } from './services/ec2/query-fields';
import { test, expect } from './support/request-check';
import { items, STATE_BOUND_MS, type Xml } from './services/ec2/ec2';
import { ec2Api, held } from './services/ec2/ec2-requests';
import { waitFor } from './support/wait';
import {
  resources,
  load,
  tag,
  tags,
  tagging,
  required,
  value,
  mappings,
  comparePage,
  paged,
  timestampOf,
  type Resources,
} from './services/ec2/resources';

for (const next of [false, true]) {
  test('studio.ec2-request-instance-sources' + (next ? '-next' : ''), async ({ ctx, studio }) => {
    const r = await resources(ctx);
    const api = await ec2Api(studio);
    const size = api.INSTANCES_PAGE_SIZE;
    const { listInstanceSources } = await load<{
      listInstanceSources(
        e: string,
        t: string | undefined,
        s: AbortSignal,
      ): Promise<{ items: unknown[]; next?: string }>;
    }>(studio, 'instance-source-api');
    await r.source('running');
    await r.seed.stop(await r.instance('stopped'));
    if (next) {
      // One reservation per launch, even when the emulator counts reservations instead of instances.
      for (let i = 0; i < size; i += 5)
        await Promise.all(Array.from({ length: 5 }, (_, j) => r.instance('page-' + (i + j))));
    }
    await comparePage(
      next,
      (t) => listInstanceSources(studio.endpoint, t, studio.signal),
      (t) => r.direct('DescribeInstances', paged(size, t)),
      (x) =>
        items(x, 'reservationSet')
          .flatMap((y) => items(y, 'instancesSet'))
          .map((n) => ({
            id: value(n, 'instanceId'),
            name: tags(n).find((t) => t.key === 'Name')?.value || undefined,
            state: value(n, 'instanceState', 'name'),
            type: value(n, 'instanceType'),
            publicIp: value(n, 'ipAddress'),
            privateIp: value(n, 'privateIpAddress'),
            rootDeviceName: value(n, 'rootDeviceName'),
            devices: mappings(n).map((d) => ({
              device: value(d, 'deviceName'),
              volumeId: value(d, 'ebs', 'volumeId'),
            })),
          })),
    );
  });
}

interface Addresses {
  listAddresses(e: string, s: AbortSignal): Promise<unknown[]>;
  allocateAddress(
    e: string,
    input: { tags?: ReturnType<typeof tag> },
    s: AbortSignal,
  ): Promise<{ allocationId: string; publicIp: string }>;
  associateAddress(e: string, input: { allocationId: string; instanceId: string }, s: AbortSignal): Promise<string>;
  disassociateAddress(e: string, id: string, s: AbortSignal): Promise<void>;
  releaseAddress(e: string, id: string, s: AbortSignal): Promise<void>;
}
function address(n: Xml) {
  return {
    publicIp: value(n, 'publicIp'),
    allocationId: value(n, 'allocationId'),
    domain: value(n, 'domain'),
    pool: value(n, 'publicIpv4Pool'),
    borderGroup: value(n, 'networkBorderGroup'),
    associationId: value(n, 'associationId'),
    instanceId: value(n, 'instanceId'),
    interfaceId: value(n, 'networkInterfaceId'),
    privateIp: value(n, 'privateIpAddress'),
    tags: tags(n),
  };
}
async function find(r: Resources, id: string) {
  return (await r.addresses()).map(address).find((a) => a.allocationId === id);
}
async function bound(r: Resources) {
  const instanceId = await r.instance('bound'),
    allocationId = await r.allocate();
  const associationId = required(
    value(await r.direct('AssociateAddress', { InstanceId: instanceId, AllocationId: allocationId }), 'associationId'),
  );
  return { instanceId, allocationId, associationId };
}
test('studio.ec2-request-address-list', async ({ ctx, studio }) => {
  const r = await resources(ctx);
  await bound(r);
  await r.allocate();
  const api = await load<Addresses>(studio, 'address-api');
  expect(await api.listAddresses(studio.endpoint, studio.signal)).toEqual((await r.addresses()).map(address));
});
for (const tagged of [false, true]) {
  test('studio.ec2-request-allocate-address' + (tagged ? '-tags' : ''), async ({ ctx, studio }) => {
    const r = await resources(ctx);
    const api = await load<Addresses>(studio, 'address-api');
    const input = tagged ? { tags: tag(r.prefix) } : {};
    const result = await api.allocateAddress(studio.endpoint, input, studio.signal);
    r.address(result.allocationId);
    expect(await find(r, result.allocationId)).toMatchObject({ ...result, tags: input.tags ?? [] });
    if (tagged) {
      const key = 'aws:' + r.prefix;
      await r.refused(
        api.allocateAddress(studio.endpoint, { tags: [{ key, value: r.prefix }] }, studio.signal),
        'AllocateAddress',
        { ...tagging('elastic-ip', r.prefix), 'TagSpecification.1.Tag.1.Key': key },
      );
      expect((await r.addresses()).flatMap(tags).map((t) => t.key)).not.toContain(key);
    }
  });
}
test('studio.ec2-request-associate-address', async ({ ctx, studio }) => {
  const r = await resources(ctx);
  const api = await load<Addresses>(studio, 'address-api');
  const old = await bound(r);
  const stopped = await r.instance('stopped');
  await r.seed.stop(stopped);
  for (const instanceId of [old.instanceId, stopped]) {
    const allocationId = await r.allocate();
    const { result, observed } = await queryFields('AssociateAddress', ['AllowReassociation'], () =>
      api.associateAddress(studio.endpoint, { allocationId, instanceId }, studio.signal),
    );
    const associationId = required(result);
    expect(observed).toEqual([{ AllowReassociation: ['false'] }]);
    const a = await find(r, allocationId);
    expect(a).toMatchObject({ instanceId, associationId });
    expect((await held(ctx, r.port, instanceId)).publicIp).toBe(required(a?.publicIp));
  }
  expect(await find(r, old.allocationId)).toMatchObject({ associationId: undefined, instanceId: undefined });
  const instanceId = await r.instance('ended'),
    allocationId = await r.allocate();
  await r.transition(instanceId, 'TerminateInstances');
  await r.refused(
    api.associateAddress(studio.endpoint, { allocationId, instanceId }, studio.signal),
    'AssociateAddress',
    { AllocationId: allocationId, InstanceId: instanceId, AllowReassociation: 'false' },
  );
  expect(await find(r, allocationId)).toMatchObject({ associationId: undefined, instanceId: undefined });
});
test('studio.ec2-request-disassociate-address', async ({ ctx, studio }) => {
  const r = await resources(ctx);
  const api = await load<Addresses>(studio, 'address-api');
  const b = await bound(r);
  const ip = required((await find(r, b.allocationId))?.publicIp);
  const remove = () => api.disassociateAddress(studio.endpoint, b.associationId, studio.signal);
  await remove();
  const free = async () => {
    expect(await find(r, b.allocationId)).toMatchObject({ associationId: undefined, instanceId: undefined });
    expect((await held(ctx, r.port, b.instanceId)).publicIp).not.toBe(ip);
  };
  await free();
  await r.refused(remove(), 'DisassociateAddress', { AssociationId: b.associationId });
  await free();
});
test('studio.ec2-request-release-address', async ({ ctx, studio }) => {
  const r = await resources(ctx);
  const api = await load<Addresses>(studio, 'address-api');
  const b = await bound(r),
    id = await r.allocate();
  await api.releaseAddress(studio.endpoint, id, studio.signal);
  expect(await find(r, id)).toBeUndefined();
  await r.refused(api.releaseAddress(studio.endpoint, b.allocationId, studio.signal), 'ReleaseAddress', {
    AllocationId: b.allocationId,
  });
  expect(await find(r, b.allocationId)).toMatchObject(b);
});

test('studio.ec2-request-snapshot-volumes-next', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await ec2Api(studio);
  for (let i = 0; i <= api.VOLUMES_PAGE_SIZE; i++) await r.volume();
  await comparePage(
    true,
    async (t) => {
      const p = await api.listVolumes(studio.endpoint, t, studio.signal);
      return { ...p, items: p.items.map(({ id, size, state, zone }) => ({ id, size, state, zone })) };
    },
    (t) => r.direct('DescribeVolumes', paged(api.VOLUMES_PAGE_SIZE, t)),
    (x) =>
      items(x, 'volumeSet').map((v) => ({
        id: value(v, 'volumeId'),
        size: Number(value(v, 'size')),
        zone: value(v, 'availabilityZone'),
        state: value(v, 'status'),
      })),
  );
});

interface Snapshots {
  SNAPSHOTS_PAGE_SIZE: number;
  listSnapshots(e: string, t: string | undefined, s: AbortSignal): Promise<{ items: unknown[]; next?: string }>;
  createSnapshot(
    e: string,
    input: { volumeId: string; description?: string; tags?: ReturnType<typeof tag> },
    s: AbortSignal,
  ): Promise<string>;
  deleteSnapshot(e: string, id: string, s: AbortSignal): Promise<void>;
}
for (const choice of [false, true])
  for (const next of [false, true]) {
    test(
      'studio.ec2-request-' + (choice ? 'image-snapshots' : 'snapshot-list') + (next ? '-next' : ''),
      async ({ ctx, studio }) => {
        const r = await resources(ctx),
          api = await ec2Api(studio),
          snaps = await load<Snapshots>(studio, 'snapshot-api');
        const size = choice ? api.VOLUMES_PAGE_SIZE : snaps.SNAPSHOTS_PAGE_SIZE;
        const id = await r.volume(),
          ids = [];
        for (let i = 0; i < (next ? size + 2 : 2); i++) ids.push(await r.snap(id));
        await r.completed(ids);
        const read = choice ? api.listVolumeSnapshots : snaps.listSnapshots;
        await comparePage<unknown>(
          next,
          (t) => read(studio.endpoint, t, studio.signal),
          (t) => r.direct('DescribeSnapshots', { 'Owner.1': 'self', ...paged(size, t) }),
          (x) =>
            items(x, 'snapshotSet').map((n) => ({
              id: value(n, 'snapshotId'),
              volumeId: value(n, 'volumeId'),
              size: Number(value(n, 'volumeSize')),
              state: value(n, 'status'),
              description: value(n, 'description'),
              ...(choice
                ? {}
                : {
                    progress: value(n, 'progress'),
                    startedAt: timestampOf(required(value(n, 'startTime'))),
                    tags: tags(n),
                  }),
            })),
        );
      },
    );
  }
for (const shape of ['', '-description', '-tags', '-details']) {
  test('studio.ec2-request-create-snapshot' + shape, async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await load<Snapshots>(studio, 'snapshot-api');
    const volumeId = await r.volume();
    const input = {
      volumeId,
      ...(shape === '-description' || shape === '-details' ? { description: r.prefix.padEnd(256, 'd') } : {}),
      ...(shape === '-tags' || shape === '-details' ? { tags: tag(r.prefix) } : {}),
    };
    const id = r.snapshot(await api.createSnapshot(studio.endpoint, input, studio.signal));
    const row = (await r.completed([id])).find((n) => value(n, 'snapshotId') === id);
    expect(value(row, 'volumeId')).toBe(volumeId);
    expect(value(row, 'description')).toEqual(input.description);
    expect(tags(row)).toEqual(input.tags ?? []);
    if (!shape) {
      const gone = await r.volume();
      await r.direct('DeleteVolume', { VolumeId: gone });
      await r.refused(api.createSnapshot(studio.endpoint, { volumeId: gone }, studio.signal), 'CreateSnapshot', {
        VolumeId: gone,
      });
      expect((await r.snapshots()).map((n) => value(n, 'volumeId'))).not.toContain(gone);
    }
  });
}
test('studio.ec2-request-delete-snapshot', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await load<Snapshots>(studio, 'snapshot-api');
  const volume = await r.volume(),
    free = await r.snap(volume),
    used = await r.snap(volume);
  await r.completed([free, used]);
  r.image(
    required(
      value(
        await r.direct('RegisterImage', {
          Name: r.prefix,
          RootDeviceName: '/dev/xvda',
          'BlockDeviceMapping.1.DeviceName': '/dev/xvda',
          'BlockDeviceMapping.1.Ebs.SnapshotId': used,
        }),
        'imageId',
      ),
    ),
  );
  await api.deleteSnapshot(studio.endpoint, free, studio.signal);
  r.snapshotSet.delete(free);
  expect((await r.snapshots()).map((n) => value(n, 'snapshotId'))).not.toContain(free);
  await r.refused(api.deleteSnapshot(studio.endpoint, used, studio.signal), 'DeleteSnapshot', { SnapshotId: used });
  expect((await r.snapshots()).map((n) => value(n, 'snapshotId'))).toContain(used);
});
test('studio.ec2-request-console-output', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    id = await r.instance('console');
  const api = await load<{ getConsoleOutput(e: string, id: string, s: AbortSignal): Promise<unknown> }>(
    studio,
    'console-api',
  );
  const compare = async () => {
    const { text, timestamp } = await r.output(id);
    expect(text).toBeTruthy();
    expect(await api.getConsoleOutput(studio.endpoint, id, studio.signal)).toEqual({
      log: { kind: 'text', text },
      timestamp,
    });
    return text;
  };
  const initial = await compare();
  await r.seed.stop(id);
  await compare();
  await r.transition(id, 'StartInstances');
  expect(
    await waitFor(STATE_BOUND_MS, async () => ((await r.output(id)).text.length > initial.length ? true : undefined)),
  ).toBe(true);
  expect(await compare()).not.toBe(initial);
  await r.transition(id, 'TerminateInstances');
  await compare();
});
