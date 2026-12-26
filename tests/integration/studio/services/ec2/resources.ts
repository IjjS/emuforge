import { expect, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';
import { items, textAt, ec2, restingInstance, instanceDirect, type Xml, STATE_BOUND_MS } from './ec2';
import { asked, everyDirect, seeded, ownVolumes, makeVolume } from './ec2-requests';
import { freeVolume, readVolume, attachmentConfirmed } from './volumes';

export type Params = Record<string, string>;
export const value = (x: Xml | undefined, ...path: string[]) => textAt(x, ...path) || undefined;
export const tags = (x: Xml | undefined) =>
  items(x, 'tagSet').map((t) => ({ key: textAt(t, 'key'), value: textAt(t, 'value') ?? '' }));
export const tag = (name: string) => [{ key: 'Name', value: name }];
export function tagging(kind: string, name: string, base = 'TagSpecification.1'): Params {
  return { [base + '.ResourceType']: kind, [base + '.Tag.1.Key']: 'Name', [base + '.Tag.1.Value']: name };
}
export function filters(fields: Params): Params {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([key, v], i) => [
      ['Filter.' + (i + 1) + '.Name', key],
      ['Filter.' + (i + 1) + '.Value.1', v],
    ]),
  );
}
export function required(v: string | null | undefined) {
  if (!v) throw new Error('Missing required EC2 value');
  return v;
}
// The SDK rounds fractional seconds to the nearest millisecond. Date.parse alone truncates them.
export function timestampOf(raw: string) {
  const fraction = /\.(\d+)(?=Z|[+-])/.exec(raw);
  if (!fraction) return new Date(raw);
  const seconds = Date.parse(raw.replace(fraction[0], ''));
  return new Date(seconds + Math.round(Number(fraction[0]) * 1000));
}

export function mappings(x: Xml) {
  return items(x, 'blockDeviceMapping');
}
export function snapshotIds(x: Xml) {
  return mappings(x).flatMap((m) => value(m, 'ebs', 'snapshotId') ?? []);
}
export async function resources(ctx: Ctx) {
  const disks = ownVolumes(ctx, ctx.emulatorPort);
  const { port, prefix, seed, world } = await seeded(ctx, 'r' + crypto.randomUUID().slice(0, 8));
  disks.noteBootVolumes(prefix);
  const zone = Object.keys(world.subnet)[0]!;
  const direct = async (action: string, params: Params = {}) => (await asked(ctx, port, action, params)).root;
  const all = (action: string, set: string, params: Params = {}) => everyDirect(ctx, port, action, set, params);
  const instance = (suffix: string) => seed.instance({ name: prefix + '-' + suffix, subnetId: world.subnet[zone]! });
  const transition = async (id: string, action: string) => {
    const before = await instanceDirect(ctx, port, id);
    await direct(action, { 'InstanceId.1': id });
    expect(await restingInstance(ctx, port, id, before!.state)).toBeTruthy();
  };
  const volume = async () => {
    const id = await makeVolume(ctx, port, { AvailabilityZone: zone, Size: '3' });
    disks.ids.push(id);
    return id;
  };
  const source = async (suffix: string) => {
    const id = await instance(suffix);
    const extra = await volume();
    await freeVolume(ctx, port, extra);
    const target = { instanceId: id, device: '/dev/sdf' };
    await direct('AttachVolume', { InstanceId: id, VolumeId: extra, Device: target.device });
    const node = await waitFor(STATE_BOUND_MS, async () => {
      const disk = await readVolume(ctx, port, extra);
      if (!disk || !(await attachmentConfirmed(ctx, disk, 'attach', target))) return undefined;
      const raw = await direct('DescribeInstances', { 'InstanceId.1': id });
      const n = items(items(raw, 'reservationSet')[0], 'instancesSet')[0]!;
      return mappings(n).some((m) => value(m, 'ebs', 'volumeId') === extra) ? n : undefined;
    });
    expect(node).toBeDefined();
    return { id, root: required(value(node, 'rootDeviceName')), devices: mappings(node!) };
  };
  const addresses = () => all('DescribeAddresses', 'addressesSet');
  const snapshots = () => all('DescribeSnapshots', 'snapshotSet', { 'Owner.1': 'self' });
  const images = () => all('DescribeImages', 'imagesSet', { 'Owner.1': 'self' });
  const templates = () => all('DescribeLaunchTemplates', 'launchTemplates');
  const version = async (id: string) =>
    items(
      await direct('DescribeLaunchTemplateVersions', { LaunchTemplateId: id, 'LaunchTemplateVersion.1': '$Default' }),
      'launchTemplateVersionSet',
    )[0]!;
  const addressIds = new Set<string>(),
    snapshotSet = new Set<string>(),
    imageIds = new Set<string>(),
    templateIds = new Set<string>();
  const cleanup = async (action: string, params: Params) => {
    const a = await ec2(ctx, port, action, params);
    if (a.status !== 200) ctx.log('cleanup ' + action + ' ' + a.status + ' ' + a.code);
  };
  ctx.own({
    dispose: async () => {
      if (addressIds.size)
        for (const a of await addresses()) {
          const id = required(value(a, 'allocationId'));
          if (!addressIds.has(id)) continue;
          const binding = value(a, 'associationId');
          if (binding) await cleanup('DisassociateAddress', { AssociationId: binding });
          await cleanup('ReleaseAddress', { AllocationId: id });
        }
      for (const id of templateIds) await cleanup('DeleteLaunchTemplate', { LaunchTemplateId: id });
      for (const id of imageIds) await cleanup('DeregisterImage', { ImageId: id });
      for (const id of snapshotSet) await cleanup('DeleteSnapshot', { SnapshotId: id });
    },
  });
  const own = (ids: Set<string>) => (id: string) => {
    ids.add(required(id));
    return id;
  };
  const address = own(addressIds),
    snapshot = own(snapshotSet),
    image = own(imageIds),
    template = own(templateIds);
  const allocate = async () =>
    address(required(value(await direct('AllocateAddress', tagging('elastic-ip', prefix)), 'allocationId')));
  const snap = async (id: string) =>
    snapshot(
      required(
        value(
          await direct('CreateSnapshot', { VolumeId: id, Description: prefix, ...tagging('snapshot', prefix) }),
          'snapshotId',
        ),
      ),
    );
  const completed = async (ids: string[]) => {
    const ready = await waitFor(STATE_BOUND_MS, async () => {
      const rows = await snapshots();
      return ids.every((id) => rows.some((s) => value(s, 'snapshotId') === id && value(s, 'completionTime')))
        ? rows
        : undefined;
    });
    expect(ready).toBeDefined();
    return ready!;
  };
  const save = async (name: string, complete = true) => {
    const result = await direct('CreateLaunchTemplate', {
      LaunchTemplateName: name,
      VersionDescription: name,
      ...tagging('launch-template', name),
      ...tagging('instance', name, 'LaunchTemplateData.TagSpecification.1'),
      'LaunchTemplateData.InstanceType': world.type,
      ...(complete ? { 'LaunchTemplateData.ImageId': world.image.id } : {}),
    });
    return template(required(value(result, 'launchTemplate', 'launchTemplateId')));
  };
  const multi = async (name: string) => {
    const id = await save(name);
    await direct('CreateLaunchTemplateVersion', {
      LaunchTemplateId: id,
      SourceVersion: '1',
      VersionDescription: name + '-latest',
      'LaunchTemplateData.InstanceType': 't3.small',
    });
    return id;
  };
  const capture = async (id: string) => {
    image(id);
    const row = (await images()).find((x) => value(x, 'imageId') === id)!;
    const ids = snapshotIds(row);
    expect(ids.length).toBeGreaterThan(0);
    ids.forEach(snapshot);
    await completed(ids);
    return row;
  };
  const output = async (id: string) => {
    const x = await direct('GetConsoleOutput', { InstanceId: id });
    return {
      text: Buffer.from(value(x, 'output') ?? '', 'base64').toString('utf8'),
      timestamp: timestampOf(required(value(x, 'timestamp'))),
    };
  };
  const refused = async (call: Promise<unknown>, action: string, params: Params) => {
    const error = await call.then(
      () => undefined,
      (e) => e,
    );
    const a = await ec2(ctx, port, action, params);
    expect(a.status).toBeGreaterThanOrEqual(400);
    expect(error).toMatchObject({ failure: { message: required(a.message) } });
  };
  return {
    ctx,
    port,
    prefix,
    seed,
    world,
    zone,
    direct,
    all,
    instance,
    transition,
    volume,
    source,
    addresses,
    snapshots,
    images,
    templates,
    version,
    address,
    snapshot,
    image,
    template,
    allocate,
    snap,
    completed,
    save,
    multi,
    capture,
    output,
    refused,
    addressIds,
    snapshotSet,
    imageIds,
    templateIds,
  };
}
export type Resources = Awaited<ReturnType<typeof resources>>;

// Compare the same page on both paths, including the boundary the caller will use next.
export async function comparePage<T>(
  next: boolean,
  read: (token?: string) => Promise<{ items: T[]; next?: string }>,
  direct: (token?: string) => Promise<Xml>,
  rows: (x: Xml) => unknown[],
) {
  let token: string | undefined;
  for (let i = 0; i <= (next ? 1 : 0); i++) {
    const actual = await read(token);
    const raw = await direct(token);
    const expected = rows(raw);
    expect(expected.length).toBeGreaterThan(0);
    expect(actual.items).toEqual(expected);
    expect(actual.next).toEqual(value(raw, 'nextToken'));
    token = actual.next;
    if (next && i === 0) expect(token).toBeTruthy();
  }
}
export function paged(size: number, token?: string): Params {
  return { MaxResults: String(size), ...(token ? { NextToken: token } : {}) };
}
export async function choices<T>(read: Promise<{ choices: T[]; nextToken?: string }>) {
  const { choices, nextToken } = await read;
  return { items: choices, ...(nextToken ? { next: nextToken } : {}) };
}
export const load = <T>(studio: StudioCode, name: string) =>
  studio.load<T>('providers/aws/area/services/ec2/' + name + '.ts');
