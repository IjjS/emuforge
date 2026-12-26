import { test, expect } from './support/request-check';
import { child, items } from './services/ec2/ec2';
import { ec2Api, Network, type TypeChoice, type ChoicePage } from './services/ec2/ec2-requests';
import { choices, comparePage, filters, load, paged, required, resources, value } from './services/ec2/resources';
import { iam, profile } from './services/ec2/template-profiles';

interface TemplateChoices {
  listTemplateVpcs(e: string, t: string | undefined, s: AbortSignal): Promise<ChoicePage<unknown>>;
  typeFitsTemplate(c: TypeChoice, limits: { architecture: string; offerings?: ReadonlySet<string> }): boolean;
}

for (const named of [false, true]) {
  test('studio.ec2-request-template-images' + (named ? '-name' : '') + '-next', async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await ec2Api(studio);
    const size = api.CHOICES_PAGE_SIZE;
    const text = named ? r.prefix : undefined;
    if (named)
      for (let i = 0; i <= size; i++) {
        const x = await r.direct('RegisterImage', { Name: 'image-' + r.prefix + '-' + i, RootDeviceName: '/dev/xvda' });
        r.image(required(value(x, 'imageId')));
      }
    await comparePage(
      true,
      (t) => choices(api.listImageChoices(studio.endpoint, text, t, studio.signal)),
      (t) => r.direct('DescribeImages', { ...paged(size, t), ...(text ? filters({ name: '*' + text + '*' }) : {}) }),
      (x) =>
        items(x, 'imagesSet').map((n) => ({
          id: value(n, 'imageId'),
          name: value(n, 'name'),
          architecture: value(n, 'architecture'),
          description: value(n, 'description'),
        })),
    );
  });
  for (const next of [false, true]) {
    test(
      'studio.ec2-request-template-types' + (named ? '-name' : '') + (next ? '-next' : ''),
      async ({ ctx, studio }) => {
        const r = await resources(ctx),
          api = await ec2Api(studio);
        const { typeFitsTemplate } = await load<TemplateChoices>(studio, 'template-create-api');
        const architecture = required(
          value(
            items(await r.direct('DescribeImages', { 'ImageId.1': r.world.image.id }), 'imagesSet')[0],
            'architecture',
          ),
        );
        const offerings = await api.listInstanceTypeOfferings(studio.endpoint, r.zone, studio.signal);
        const offered = new Set(
          (
            await r.all('DescribeInstanceTypeOfferings', 'instanceTypeOfferingSet', {
              LocationType: 'availability-zone',
              ...filters({ location: r.zone }),
            })
          ).map((n) => value(n, 'instanceType')),
        );
        const check = async (text?: string, empty = false) => {
          const match = text ? { 'instance-type': '*' + text + '*' } : {};
          const compatible = new Set(
            (
              await r.all(
                'DescribeInstanceTypes',
                'instanceTypeSet',
                filters({ ...match, 'processor-info.supported-architecture': architecture }),
              )
            ).map((n) => value(n, 'instanceType')),
          );
          if (empty) expect(compatible.size).toBe(0);
          const selected = (c: TypeChoice) => c.type;
          await comparePage(
            next,
            async (t) => {
              const page = await choices(api.listInstanceTypeChoices(studio.endpoint, text, t, studio.signal));
              const allowed = page.items.filter((c) => compatible.has(c.type));
              expect(page.items.filter((c) => typeFitsTemplate(c, { architecture })).map(selected)).toEqual(
                allowed.map(selected),
              );
              expect(page.items.filter((c) => typeFitsTemplate(c, { architecture, offerings })).map(selected)).toEqual(
                allowed.filter((c) => offered.has(c.type)).map(selected),
              );
              return page;
            },
            (t) => r.direct('DescribeInstanceTypes', { ...paged(api.CHOICES_PAGE_SIZE, t), ...filters(match) }),
            (x) =>
              items(x, 'instanceTypeSet').map((n) => ({
                type: value(n, 'instanceType'),
                vcpus: Number(value(n, 'vCpuInfo', 'defaultVCpus')),
                memoryMiB: Number(value(n, 'memoryInfo', 'sizeInMiB')),
                architectures: items(child(n, 'processorInfo'), 'supportedArchitectures').map((a) => a.text),
              })),
          );
        };
        await check(named ? 'm' : undefined);
        if (named && !next) await check('t4g.', true);
      },
    );
  }
}
for (const next of [false, true]) {
  test('studio.ec2-request-template-vpcs' + (next ? '-next' : ''), async ({ ctx, studio }) => {
    const r = await resources(ctx),
      api = await ec2Api(studio),
      network = new Network(ctx, r.port);
    const { listTemplateVpcs } = await load<TemplateChoices>(studio, 'template-create-api');
    for (let i = 0; i < (next ? api.CHOICES_PAGE_SIZE + 1 : 1); i++)
      await network.vpc('10.' + i + '.0.0/16', r.prefix + i);
    await comparePage(
      next,
      (t) => choices(listTemplateVpcs(studio.endpoint, t, studio.signal)),
      (t) => r.direct('DescribeVpcs', paged(api.CHOICES_PAGE_SIZE, t)),
      (x) =>
        items(x, 'vpcSet').map((n) => ({
          id: value(n, 'vpcId'),
          cidr: value(n, 'cidrBlock'),
          state: value(n, 'state'),
        })),
    );
  });
}
test('studio.ec2-request-template-zones', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await ec2Api(studio);
  const zones = items(await r.direct('DescribeAvailabilityZones'), 'availabilityZoneInfo');
  expect(zones.length).toBeGreaterThan(0);
  expect(await api.listAvailabilityZoneDetails(studio.endpoint, studio.signal)).toEqual(
    zones.map((n) => ({ name: value(n, 'zoneName'), id: value(n, 'zoneId'), state: value(n, 'zoneState') })),
  );
});
test('studio.ec2-request-template-profiles-next', async ({ ctx, studio }) => {
  const r = await resources(ctx),
    api = await ec2Api(studio);
  for (let i = 0; i < 52; i++) await profile(r, r.prefix + i);
  const source = api.instanceProfileChoices(studio.endpoint);
  let marker: string | undefined;
  for (let i = 0; i < 2; i++) {
    const page = await source.read(studio.endpoint, undefined, marker, studio.signal);
    const raw = await iam(r, 'ListInstanceProfiles', { MaxItems: '50', ...(marker ? { Marker: marker } : {}) });
    const profiles = child(raw, 'InstanceProfiles')!.children;
    expect(profiles.length).toBeGreaterThan(0);
    expect(page.items.map(({ name, arn }) => ({ name, arn }))).toEqual(
      profiles.map((p) => ({ name: value(p, 'InstanceProfileName'), arn: value(p, 'Arn') })),
    );
    expect(page.next).toEqual(value(raw, 'IsTruncated') === 'true' ? value(raw, 'Marker') : undefined);
    if (!i) expect(page.next).toBeTruthy();
    marker = page.next;
  }
});
test('studio.ec2-request-template-groups-name-next', async ({ ctx, studio }) => {
  // Register the network first so its matching group is removed before the VPC.
  const network = new Network(ctx, ctx.emulatorPort);
  const r = await resources(ctx),
    api = await ec2Api(studio),
    vpcId = r.world.defaultVpc;
  for (let i = 0; i <= api.SECURITY_GROUPS_PAGE_SIZE; i++)
    await r.seed.group(r.prefix + '-match-' + i, r.prefix, vpcId);
  await r.seed.group(r.prefix + '-other', r.prefix, vpcId);
  const other = await network.vpc('10.200.0.0/16', r.prefix + '-other');
  const foreign = await r.seed.group(r.prefix + '-match-z', r.prefix, other);
  const pattern = '*' + r.prefix + '-match*';
  await comparePage(
    true,
    async (t) => {
      const page = await choices(
        api.listSecurityGroupChoices(studio.endpoint, { vpcId, name: r.prefix + '-match' }, t, studio.signal),
      );
      return { ...page, items: page.items.map(({ id, name, vpcId }) => ({ id, name, vpcId })) };
    },
    async (t) => {
      const page = paged(api.SECURITY_GROUPS_PAGE_SIZE, t);
      const scoped = await r.direct('DescribeSecurityGroups', {
        ...page,
        ...filters({ 'vpc-id': vpcId, 'group-name': pattern }),
      });
      if (t) {
        const unscoped = await r.direct('DescribeSecurityGroups', { ...page, ...filters({ 'group-name': pattern }) });
        const ids = (x: typeof scoped) => items(x, 'securityGroupInfo').map((n) => value(n, 'groupId'));
        expect(ids(unscoped)).toContain(foreign);
        expect(ids(scoped)).not.toContain(foreign);
      }
      return scoped;
    },
    (x) =>
      items(x, 'securityGroupInfo').map((n) => ({
        id: value(n, 'groupId'),
        name: value(n, 'groupName'),
        vpcId: value(n, 'vpcId'),
      })),
  );
});
