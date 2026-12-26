import { test, expect } from './support/request-check';
import { child, ec2, items, instancesDirect, type Xml } from './services/ec2/ec2';
import { ec2Api, held, instanceAtRest, makeProfile, ownInstances } from './services/ec2/ec2-requests';
import {
  comparePage,
  load,
  paged,
  required,
  resources,
  tag,
  tags,
  value,
  timestampOf,
  type Resources,
} from './services/ec2/resources';
import { profile } from './services/ec2/template-profiles';

interface Lists {
  TEMPLATES_PAGE_SIZE: number;
  listLaunchTemplates(e: string, t: string | undefined, s: AbortSignal): Promise<{ items: unknown[]; next?: string }>;
  deleteLaunchTemplate(e: string, id: string, s: AbortSignal): Promise<void>;
}
interface Launch {
  getDefaultTemplateVersion(e: string, id: string, s: AbortSignal): Promise<unknown>;
  launchFromTemplate(e: string, id: string, s: AbortSignal): Promise<string>;
}
interface Create {
  createLaunchTemplate(
    e: string,
    input: object,
    s: AbortSignal,
  ): Promise<{ id: string; warnings: { message?: string }[] }>;
}
for (const next of [false, true]) {
  test('studio.ec2-request-templates' + (next ? '-next' : ''), async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await load<Lists>(studio, 'template-list-api');
    const size = api.TEMPLATES_PAGE_SIZE;
    for (let i = 0; i < (next ? size + 1 : 2); i++) await r.multi(r.prefix + i);
    await comparePage(
      next,
      (t) => api.listLaunchTemplates(studio.endpoint, t, studio.signal),
      (t) => r.direct('DescribeLaunchTemplates', paged(size, t)),
      (x) =>
        items(x, 'launchTemplates').map((n) => ({
          id: value(n, 'launchTemplateId'),
          name: value(n, 'launchTemplateName'),
          defaultVersion: Number(value(n, 'defaultVersionNumber')),
          latestVersion: Number(value(n, 'latestVersionNumber')),
          createdAt: timestampOf(required(value(n, 'createTime'))),
          tags: tags(n),
        })),
    );
  });
}
async function deleted(r: Resources) {
  const id = await r.save(r.prefix + '-deleted');
  await r.direct('DeleteLaunchTemplate', { LaunchTemplateId: id });
  r.templateIds.delete(id);
  return id;
}
test('studio.ec2-request-template-default', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await load<Launch>(studio, 'template-launch-api');
  const id = await r.multi(r.prefix),
    gone = await deleted(r);
  const v = await r.version(id),
    data = child(v, 'launchTemplateData');
  const row = (await r.templates()).find((x) => value(x, 'launchTemplateId') === id);
  expect(value(row, 'latestVersionNumber')).not.toBe(value(v, 'versionNumber'));
  const read = (id: string) => api.getDefaultTemplateVersion(studio.endpoint, id, studio.signal);
  expect(await read(id)).toEqual({
    number: Number(value(v, 'versionNumber')),
    description: value(v, 'versionDescription'),
    imageId: value(data, 'imageId'),
    instanceType: value(data, 'instanceType'),
  });
  await r.refused(read(gone), 'DescribeLaunchTemplateVersions', {
    LaunchTemplateId: gone,
    'LaunchTemplateVersion.1': '$Default',
  });
});
test('studio.ec2-request-launch-template', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await load<Launch>(studio, 'template-launch-api'),
    state = await ec2Api(studio);
  const ids = ownInstances(ctx, r.port, state);
  const id = await r.multi(r.prefix);
  const data = child(await r.version(id), 'launchTemplateData');
  const launch = (id: string) => api.launchFromTemplate(studio.endpoint, id, studio.signal);
  const initial = new Set((await instancesDirect(ctx, r.port, {})).map((i) => i.id));
  const launched = await launch(id);
  ids.push(launched);
  const additions = (await instancesDirect(ctx, r.port, {})).filter((i) => !initial.has(i.id));
  ids.push(
    ...additions
      .filter((i) => i.id !== launched && (i.tags.Name === r.prefix || i.tags['aws:ec2launchtemplate:id'] === id))
      .map((i) => i.id),
  );
  expect(additions.map((i) => i.id)).toEqual([launched]);
  const instance = await instanceAtRest(ctx, r.port, state, launched);
  expect(instance.imageId).toBe(required(value(data, 'imageId')));
  expect(instance.type).toBe(required(value(data, 'instanceType')));
  const spec = items(data, 'tagSpecificationSet').find((x) => value(x, 'resourceType') === 'instance');
  expect(tags(spec)).toEqual(tag(r.prefix));
  expect(instance.tags).toMatchObject({ Name: r.prefix });
  const inventory = async () => (await instancesDirect(ctx, r.port, {})).map((i) => i.id).sort();
  const before = await inventory();
  for (const invalid of [await r.save(r.prefix + '-partial', false), await deleted(r)]) {
    await r.refused(launch(invalid), 'RunInstances', {
      'LaunchTemplate.LaunchTemplateId': invalid,
      MinCount: '1',
      MaxCount: '1',
    });
    expect(await inventory()).toEqual(before);
  }
});
test('studio.ec2-request-delete-template', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await load<Lists>(studio, 'template-list-api');
  const id = await r.multi(r.prefix);
  const state = await ec2Api(studio),
    ids = ownInstances(ctx, r.port, state);
  const run = await r.direct('RunInstances', { 'LaunchTemplate.LaunchTemplateId': id, MinCount: '1', MaxCount: '1' });
  const launched = required(value(items(run, 'instancesSet')[0], 'instanceId'));
  ids.push(launched);
  const before = await instanceAtRest(ctx, r.port, state, launched);
  const remove = () => api.deleteLaunchTemplate(studio.endpoint, id, studio.signal);
  const check = async () => {
    expect((await r.templates()).map((n) => value(n, 'launchTemplateId'))).not.toContain(id);
    const answer = await ec2(ctx, r.port, 'DescribeLaunchTemplateVersions', { LaunchTemplateId: id });
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(items(answer.root, 'launchTemplateVersionSet')).toEqual([]);
    expect((await held(ctx, r.port, launched)).state).toBe(before.state);
  };
  await remove();
  r.templateIds.delete(id);
  await check();
  await r.refused(remove(), 'DeleteLaunchTemplate', { LaunchTemplateId: id });
  await check();
});

function fields(node: Xml, expected: Record<string, string | number | boolean>) {
  for (const [path, v] of Object.entries(expected)) expect(value(node, ...path.split('.')), path).toEqual(String(v));
}
for (const shape of [
  'minimal',
  'profile-warning',
  'network',
  'subnet',
  'subnet-false',
  'groups',
  'groups-false',
  'spot',
  'enclave',
  'flags',
  'settings',
]) {
  test('studio.ec2-request-create-template-' + shape, async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await load<Create>(studio, 'template-create-api');
    const name = r.prefix,
      imageId = r.world.image.id,
      instanceType = r.world.type,
      zone = r.zone;
    const settings = shape === 'settings',
      warning = shape === 'profile-warning',
      network = shape === 'network' || settings;
    const subnet = shape.startsWith('subnet') || shape.startsWith('groups');
    const groups =
      network || shape.startsWith('groups')
        ? [await r.seed.group(name + '-group', name, r.world.defaultVpc)]
        : undefined;
    const instanceProfileName = name + '-profile';
    if (warning) {
      const remove = await profile(r, instanceProfileName);
      const profiles = (await ec2Api(studio)).instanceProfileChoices(studio.endpoint);
      const page = await profiles.read(studio.endpoint, undefined, undefined, studio.signal);
      expect(page.items.map((p) => p.name)).toContain(instanceProfileName);
      await remove();
    }
    if (settings) await makeProfile(ctx, r.port, instanceProfileName);
    const keyName = settings ? await r.seed.keyPair(name + '-key') : undefined;
    const userData = 'echo "안녕하세요"';
    const input = {
      name,
      imageId,
      ...(network ? { securityGroupIds: groups, zone, tenancy: 'default' } : {}),
      ...(warning || settings ? { instanceProfileName, instanceType } : {}),
      ...(subnet
        ? {
            networkInterface: {
              subnetId: r.world.subnet[zone],
              ...(groups ? { securityGroupIds: groups } : {}),
              ...(shape.endsWith('-false') ? { associatePublicIp: false } : {}),
            },
          }
        : {}),
      ...(shape === 'spot' ? { marketType: 'spot' } : {}),
      ...(shape === 'enclave' ? { enclave: true } : {}),
      ...(settings || shape === 'flags'
        ? { terminationProtection: settings, stopProtection: settings, monitoring: settings, ebsOptimized: settings }
        : {}),
      ...(settings
        ? {
            versionDescription: name,
            templateTags: tag(name),
            keyName,
            shutdownBehavior: 'terminate',
            userData,
            instanceTags: tag(name + '-vm'),
            volumeTags: tag(name + '-disk'),
            metadataTokens: 'required',
            metadataHopLimit: 3,
            metadataTags: 'enabled',
            cpuCredits: 'standard',
            cpuOptions: { coreCount: 1, threadsPerCore: 1 },
            autoRecovery: 'default',
            hostnameType: 'ip-name',
            capacityReservationPreference: 'none',
          }
        : {}),
    };
    const send = () => api.createLaunchTemplate(studio.endpoint, input, studio.signal);
    const result = await send(),
      id = r.template(result.id);
    const row = (await r.templates()).find((x) => value(x, 'launchTemplateId') === id);
    expect(value(row, 'launchTemplateName')).toBe(name);
    expect(tags(row)).toEqual(input.templateTags ?? []);
    const v = await r.version(id),
      data = child(v, 'launchTemplateData')!;
    expect(value(v, 'versionNumber')).toBe(required(value(row, 'defaultVersionNumber')));
    expect(value(v, 'versionDescription')).toEqual(input.versionDescription);
    fields(data, { imageId });
    expect(value(data, 'instanceType')).toEqual(input.instanceType);
    expect(items(data, 'securityGroupIdSet').map((x) => x.text)).toEqual(network ? groups : []);
    expect(value(data, 'placement', 'availabilityZone')).toEqual(input.zone);
    if (network) fields(data, { 'placement.tenancy': 'default' });
    const interfaces = items(data, 'networkInterfaceSet');
    expect(interfaces).toHaveLength(subnet ? 1 : 0);
    if (subnet) {
      const nic = interfaces[0]!;
      fields(nic, { deviceIndex: 0, subnetId: r.world.subnet[zone]! });
      expect(value(nic, 'associatePublicIpAddress')).toEqual(shape.endsWith('-false') ? 'false' : undefined);
      expect(
        child(nic, 'groupSet')
          ?.children.filter((x) => x.name === 'groupId')
          .map((x) => x.text) ?? [],
      ).toEqual(groups ?? []);
    }
    if (shape === 'spot') fields(data, { 'instanceMarketOptions.marketType': 'spot' });
    if (shape === 'enclave') fields(data, { 'enclaveOptions.enabled': true });
    if (settings || shape === 'flags')
      fields(data, {
        disableApiTermination: settings,
        disableApiStop: settings,
        'monitoring.enabled': settings,
        ebsOptimized: settings,
      });
    if (settings || warning) fields(data, { 'iamInstanceProfile.name': instanceProfileName });
    if (settings) {
      fields(data, {
        keyName: keyName!,
        instanceInitiatedShutdownBehavior: 'terminate',
        userData: Buffer.from(userData).toString('base64'),
        'metadataOptions.httpTokens': 'required',
        'metadataOptions.httpPutResponseHopLimit': 3,
        'metadataOptions.instanceMetadataTags': 'enabled',
        'creditSpecification.cpuCredits': 'standard',
        'cpuOptions.coreCount': 1,
        'cpuOptions.threadsPerCore': 1,
        'maintenanceOptions.autoRecovery': 'default',
        'privateDnsNameOptions.hostnameType': 'ip-name',
        'capacityReservationSpecification.capacityReservationPreference': 'none',
      });
      expect(
        Object.fromEntries(items(data, 'tagSpecificationSet').map((s) => [value(s, 'resourceType'), tags(s)])),
      ).toEqual({ instance: input.instanceTags, volume: input.volumeTags });
    }
    if (warning) {
      const direct = await r.direct('CreateLaunchTemplate', {
        LaunchTemplateName: name + '-compare',
        'LaunchTemplateData.ImageId': imageId,
        'LaunchTemplateData.InstanceType': instanceType,
        'LaunchTemplateData.IamInstanceProfile.Name': instanceProfileName,
      });
      const other = r.template(required(value(direct, 'launchTemplate', 'launchTemplateId')));
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings.map((w) => required(w.message))).toEqual(
        items(child(direct, 'warning'), 'errorSet').map((x) => required(value(x, 'message'))),
      );
      expect(value(await r.version(other), 'launchTemplateData', 'iamInstanceProfile', 'name')).toBe(
        instanceProfileName,
      );
    }
    if (shape === 'minimal') {
      const minimal = await r.direct('CreateLaunchTemplate', {
        LaunchTemplateName: name + '-minimal',
        'LaunchTemplateData.ImageId': imageId,
      });
      const reference = r.template(required(value(minimal, 'launchTemplate', 'launchTemplateId')));
      expect(data).toEqual(child(await r.version(reference), 'launchTemplateData'));
      await r.refused(send(), 'CreateLaunchTemplate', {
        LaunchTemplateName: name,
        'LaunchTemplateData.ImageId': imageId,
      });
      expect((await r.templates()).filter((x) => value(x, 'launchTemplateName') === name)).toEqual([row]);
      expect(await r.version(id)).toEqual(v);
    }
  });
}
