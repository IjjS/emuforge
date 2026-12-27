import { queryFields } from './services/ec2/query-fields';
import { test, expect } from './support/request-check';
import { items, STATE_BOUND_MS, type Xml } from './services/ec2/ec2';
import { waitFor } from './support/wait';
import {
  comparePage,
  filters,
  load,
  mappings,
  paged,
  required,
  resources,
  snapshotIds,
  tag,
  tagging,
  tags,
  value,
  type Resources,
} from './services/ec2/resources';

interface Images {
  IMAGES_PAGE_SIZE: number;
  listImageCatalogue(
    e: string,
    scope: { owner?: string; name?: string },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ items: unknown[]; next?: string }>;
  registerImage(e: string, input: object, s: AbortSignal): Promise<string>;
  createImage(e: string, input: object, s: AbortSignal): Promise<string>;
  deregisterImage(e: string, id: string, s: AbortSignal): Promise<void>;
}
async function external(r: Resources, name: string) {
  const id = await r.instance('external');
  const answer = await r.direct('CreateImage', {
    InstanceId: id,
    Name: name,
    Description: r.prefix,
    NoReboot: 'true',
    ...tagging('image', name),
  });
  return r.capture(required(value(answer, 'imageId')));
}
function catalogue(x: Xml) {
  return items(x, 'imagesSet').map((n) => ({
    id: value(n, 'imageId'),
    name: value(n, 'name'),
    state: value(n, 'imageState'),
    ownerId: value(n, 'imageOwnerId'),
    ownerAlias: value(n, 'imageOwnerAlias'),
    architecture: value(n, 'architecture'),
    isPublic: value(n, 'isPublic') === 'true',
    rootDeviceType: value(n, 'rootDeviceType'),
    rootDeviceName: value(n, 'rootDeviceName'),
    description: value(n, 'description'),
    sourceInstanceId: value(n, 'sourceInstanceId'),
    snapshotIds: snapshotIds(n),
    tags: tags(n),
  }));
}
for (const self of [false, true])
  for (const named of [false, true])
    for (const next of [false, true]) {
      test(
        'studio.ec2-request-catalogue-' + (self ? 'self' : 'all') + (named ? '-name' : '') + (next ? '-next' : ''),
        async ({ ctx, studio }) => {
          const r = await resources(ctx),
            api = await load<Images>(studio, 'image-api');
          const size = api.IMAGES_PAGE_SIZE;
          const prefix = r.prefix + '-Match';
          await external(r, prefix + '-instance');
          for (let i = 0; i < (next ? size + 1 : 1); i++) {
            const name = prefix + i;
            r.image(
              required(
                value(
                  await r.direct('RegisterImage', {
                    Name: name,
                    RootDeviceName: '/dev/xvda',
                    ...tagging('image', name),
                  }),
                  'imageId',
                ),
              ),
            );
          }
          const scope = self ? { owner: 'self' } : {};
          const name = prefix + '*';
          await comparePage(
            next,
            (t) => api.listImageCatalogue(studio.endpoint, { ...scope, ...(named ? { name } : {}) }, t, studio.signal),
            (t) =>
              r.direct('DescribeImages', {
                ...paged(size, t),
                ...(self ? { 'Owner.1': 'self' } : {}),
                ...(named ? filters({ name }) : {}),
              }),
            catalogue,
          );
          if (named && !next) {
            const miss = name.toLowerCase();
            const direct = await r.direct('DescribeImages', {
              ...paged(size),
              ...(self ? { 'Owner.1': 'self' } : {}),
              ...filters({ name: miss }),
            });
            expect(catalogue(direct)).toEqual([]);
            expect(
              await api.listImageCatalogue(studio.endpoint, { ...scope, name: miss }, undefined, studio.signal),
            ).toEqual({ items: [] });
          }
        },
      );
    }

for (const shape of ['store', 'size', 'snapshot', 'ebs', 'options']) {
  test('studio.ec2-request-register-' + shape, async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await load<Images>(studio, 'image-api');
    const snapshotId = await r.snap(await r.volume());
    const snap = (await r.completed([snapshotId])).find((x) => value(x, 'snapshotId') === snapshotId);
    const name = r.prefix,
      rootDeviceName = '/dev/xvda';
    const rootVolume =
      shape === 'store'
        ? undefined
        : shape === 'snapshot'
          ? { snapshotId }
          : shape === 'size'
            ? { size: 6 }
            : {
                size: 7,
                type: 'gp3',
                deleteOnTermination: shape === 'options',
                ...(shape === 'ebs' ? { snapshotId } : {}),
              };
    const options = {
      description: name,
      architecture: 'x86_64',
      virtualization: 'hvm',
      enaSupport: true,
      sriovNetSupport: 'simple',
      bootMode: 'uefi',
      imdsSupport: 'v2.0',
      tpmSupport: 'v2.0',
      tags: tag(name),
    };
    const input = {
      name,
      rootDeviceName,
      ...(rootVolume ? { rootVolume } : {}),
      ...(shape === 'options' ? options : {}),
    };
    const send = () => api.registerImage(studio.endpoint, input, studio.signal);
    const id = r.image(await send());
    const row = (await r.images()).find((n) => value(n, 'imageId') === id)!;
    expect(value(row, 'name')).toBe(name);
    expect(value(row, 'rootDeviceName')).toBe(rootDeviceName);
    expect(tags(row)).toEqual(input.tags ?? []);
    if (rootVolume) {
      const [d] = mappings(row);
      expect(mappings(row)).toHaveLength(1);
      expect(value(d, 'deviceName')).toBe(rootDeviceName);
      expect(value(d, 'ebs', 'snapshotId')).toEqual(rootVolume.snapshotId);
      expect(value(d, 'ebs', 'volumeSize')).toBe(String(rootVolume.size ?? value(snap, 'volumeSize')));
      if ('type' in rootVolume) {
        expect(value(d, 'ebs', 'volumeType')).toBe(rootVolume.type);
        expect(value(d, 'ebs', 'deleteOnTermination')).toBe(String(rootVolume.deleteOnTermination));
      }
    } else {
      expect(mappings(row)).toEqual([]);
      await r.refused(send(), 'RegisterImage', { Name: name, RootDeviceName: rootDeviceName });
      expect((await r.images()).filter((n) => value(n, 'name') === name)).toEqual([row]);
    }
    if (shape === 'options') {
      const { tags: _, virtualization, ...attrs } = options;
      for (const [key, v] of Object.entries({ ...attrs, virtualizationType: virtualization }))
        expect(value(row, key), key).toBe(String(v));
    }
  });
}

for (const shape of ['default', 'skip', 'tags', 'exclude', 'keep', 'delete', 'custom']) {
  test('studio.ec2-request-create-image-' + shape, async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await load<Images>(studio, 'image-api');
    for (const running of [true, false]) {
      const suffix = running ? 'running' : 'stopped';
      const { id: instanceId, root, devices } = await r.source(suffix);
      if (!running) await r.seed.stop(instanceId);
      const name = r.prefix + '-' + suffix;
      const extra = required(
        value(
          devices.find((d) => value(d, 'deviceName') !== root),
          'deviceName',
        ),
      );
      const exclude = { device: extra, exclude: true };
      const changes =
        shape === 'custom'
          ? [{ device: root, deleteOnTermination: false }, exclude]
          : shape === 'exclude'
            ? [exclude]
            : shape === 'delete' || shape === 'keep'
              ? [{ device: extra, deleteOnTermination: shape === 'delete' }]
              : [];
      const input = {
        name,
        instanceId,
        ...(changes.length ? { devices: changes } : {}),
        ...(shape === 'skip' || shape === 'custom' ? { skipReboot: true } : {}),
        ...(shape === 'tags' || shape === 'custom'
          ? { description: name, imageTags: tag(name), snapshotTags: tag(name + '-disk') }
          : {}),
      };
      // Same disks and power state, with no mapping overrides. Do not reboot the source for this reference.
      const reference = await r.direct('CreateImage', {
        InstanceId: instanceId,
        Name: name + '-reference',
        NoReboot: 'true',
      });
      const defaults = mappings(await r.capture(required(value(reference, 'imageId'))));
      const before = await r.output(instanceId);
      const existing = (await r.snapshots()).map((x) => value(x, 'snapshotId'));
      const send = () => api.createImage(studio.endpoint, input, studio.signal);
      const deviceField = 'BlockDeviceMapping.1.DeviceName';
      const deletionField = 'BlockDeviceMapping.1.Ebs.DeleteOnTermination';
      const { result, observed } = await queryFields('CreateImage', [deviceField, deletionField], send);
      const row = await r.capture(result);
      if (shape === 'delete') expect(observed).toEqual([{ [deviceField]: [extra], [deletionField]: ['true'] }]);
      expect(value(row, 'sourceInstanceId')).toBe(instanceId);
      expect(value(row, 'name')).toBe(name);
      expect(value(row, 'description')).toEqual(input.description);
      expect(tags(row)).toEqual(input.imageTags ?? []);
      const included = devices.filter(
        (d) => !changes.some((c) => 'exclude' in c && c.device === value(d, 'deviceName')),
      );
      expect(mappings(row)).toHaveLength(included.length);
      const snapshots = await r.snapshots();
      for (const device of included) {
        const key = required(value(device, 'deviceName'));
        const mapping = mappings(row).find((m) => value(m, 'deviceName') === key);
        const snapshot = required(value(mapping, 'ebs', 'snapshotId'));
        expect(existing).not.toContain(snapshot);
        const found = snapshots.find((n) => value(n, 'snapshotId') === snapshot);
        expect(value(found, 'volumeId')).toBe(required(value(device, 'ebs', 'volumeId')));
        expect(tags(found)).toEqual(input.snapshotTags ?? []);
        const change = changes.find((c) => c.device === key);
        const original = defaults.find((d) => value(d, 'deviceName') === key);
        const expected =
          change && 'deleteOnTermination' in change
            ? String(change.deleteOnTermination)
            : required(value(original, 'ebs', 'deleteOnTermination'));
        expect(value(mapping, 'ebs', 'deleteOnTermination')).toBe(expected);
      }
      if (running && input.skipReboot) expect((await r.output(instanceId)).text).toBe(before.text);
      if (running && shape === 'default') {
        expect(before.text).toBeTruthy();
        expect(
          await waitFor(STATE_BOUND_MS, async () => {
            const after = (await r.output(instanceId)).text;
            return after.startsWith(before.text) && after.length > before.text.length ? true : undefined;
          }),
        ).toBe(true);
        const ids = async () => (await r.images()).map((x) => value(x, 'imageId')).sort();
        const saved = await ids();
        await r.refused(send(), 'CreateImage', { InstanceId: instanceId, Name: name });
        expect(await ids()).toEqual(saved);
        await r.transition(instanceId, 'TerminateInstances');
        const ended = name + '-ended';
        await r.refused(api.createImage(studio.endpoint, { name: ended, instanceId }, studio.signal), 'CreateImage', {
          Name: ended,
          InstanceId: instanceId,
        });
        expect(await ids()).toEqual(saved);
      }
    }
  });
}
test('studio.ec2-request-deregister-image', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await load<Images>(studio, 'image-api');
  const row = await external(r, r.prefix);
  const id = required(value(row, 'imageId'));
  const remove = () => api.deregisterImage(studio.endpoint, id, studio.signal);
  await remove();
  r.imageIds.delete(id);
  const check = async () => {
    expect((await r.images()).map((n) => value(n, 'imageId'))).not.toContain(id);
    expect((await r.snapshots()).map((n) => value(n, 'snapshotId'))).toEqual(expect.arrayContaining(snapshotIds(row)));
  };
  await check();
  await r.refused(remove(), 'DeregisterImage', { ImageId: id });
  await check();
});
