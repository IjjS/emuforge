import { VersionStatus } from '@aws-sdk/client-eks';
import { expect, test, ownEmulatorStudio } from './support/request-check';
import { observedPage } from './services/eks/observed';
import { detail, setup, pages, type Fixture } from './services/eks/requests';

// Use the observed response token for both the next wire assertion and the direct
// comparison. A flattened list alone cannot show whether page boundaries survived.
async function checkedPages(
  service: 'eks' | 'ec2' | 'outposts',
  read: (token?: string) => Promise<any>,
  direct: (token?: string) => Promise<unknown[] | undefined>,
) {
  return pages(async (token) => {
    const page = await observedPage(service, () => read(token));
    expect(page.items).toEqual((await direct(token)) ?? []);
    return page;
  });
}

async function listing(w: Fixture, kind: 'clusters' | 'updates' | 'insights') {
  const { name, api, e, s, eks } = w;

  const suffix = kind === 'clusters' ? '/clusters' : '/clusters/' + name + '/' + kind;
  const small = kind === 'clusters' ? 4 : 2;
  const readDirect = async (nextToken?: string, maxResults = 25) => {
    const input = { nextToken, maxResults };
    if (kind === 'clusters') {
      const page = await eks.listClusters({ ...input, include: ['all'] });
      return { items: page.clusters, next: page.nextToken };
    }
    if (kind === 'updates') {
      const page = await eks.listUpdates({ ...input, name });
      return { items: page.updateIds, next: page.nextToken };
    }
    const page = await eks.listInsights({ ...input, clusterName: name });
    return { items: page.insights, next: page.nextToken };
  };
  const direct = await pages(readDirect);
  expect(direct.length).toBeGreaterThan(small);
  for (const size of [undefined, small]) {
    let count = 0;
    const result = await checkedPages(
      'eks',
      async (token) => {
        const start = w.observed.mark();
        const args = size === undefined ? [] : [size];
        const page =
          kind === 'clusters'
            ? await api.listClusters(e, token, s, ...args)
            : kind === 'updates'
              ? await api.listUpdates(e, name, token, s, ...args)
              : await api.listInsights(e, name, token, s, ...args);
        const input = { maxResults: size ?? 25, nextToken: token };
        w.observed.rest(
          start,
          kind === 'insights'
            ? { method: 'POST', path: suffix, body: input }
            : {
                method: 'GET',
                path: suffix,
                query: { ...input, ...(kind === 'clusters' ? { include: ['all'] } : {}) },
              },
        );
        if (count++ === 0 && size) expect(page.next).toBeTruthy();
        expect(page.items.length).toBeLessThanOrEqual(size ?? 25);
        return page;
      },
      async (token) => (await readDirect(token, size)).items,
    );
    expect(result).toEqual(direct);
    if (size) expect(count).toBeGreaterThan(1);
  }
  return direct;
}

test('studio.eks-request-list', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const w = await setup(ctx, studio, emulatorPort);
  await w.seed((await w.base()).input);
  const { input } = await w.registration(w.name + '-0');
  const names = [w.name];
  for (let i = 0; i < 4; i++) {
    const name = w.name + '-' + i;
    if (i) w.track(name);
    await w.eks.registerCluster({ ...input, name });
    names.push(name);
  }
  expect((await listing(w, 'clusters')).sort()).toEqual(names.sort());
});

test('studio.eks-request-updates', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed({ ...(await w.base()).input, deletionProtection: false });
  const ids = [];
  for (const deletionProtection of [true, false, true]) {
    const { update } = await w.eks.updateClusterConfig({ name: w.name, deletionProtection });
    await w.success(update!.id!);
    expect((await w.active()).deletionProtection).toBe(deletionProtection);
    ids.push(update!.id);
  }
  expect((await listing(w, 'updates')).sort()).toEqual(ids.sort());
});

test('studio.eks-request-insights', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed((await w.base()).input);
  await listing(w, 'insights');
});

test('studio.eks-request-detail', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const input = (await w.base()).input;
  const c = await detail(
    w,
    await w.seed({
      ...input,
      resourcesVpcConfig: { ...input.resourcesVpcConfig, securityGroupIds: [], controlPlaneEgressMode: 'AWS_MANAGED' },
      deletionProtection: false,
      accessConfig: { authenticationMode: 'CONFIG_MAP' },
      remoteNetworkConfig: { remoteNodeNetworks: [], remotePodNetworks: [] },
      tags: { origin: w.name },
    }),
  );
  expect(c.deletionProtection).toBe(false);
  expect(c.remoteNetworkConfig.remotePodNetworks).toEqual([]);
  expect(w.api.nextAuthenticationModes(c.accessConfig.authenticationMode)).toEqual(['API_AND_CONFIG_MAP', 'API']);
  expect(w.api.nextEgressModes(c.resourcesVpcConfig.controlPlaneEgressMode)).toEqual([
    'CUSTOMER_ROUTED',
    'CUSTOMER_ISOLATED',
  ]);
  expect(w.api.autoModeState(c)).toBeUndefined();
  expect(w.api.autoModeSwitches(c)).toEqual({
    compute: undefined,
    loadBalancing: c.kubernetesNetworkConfig.elasticLoadBalancing.enabled,
    blockStorage: undefined,
  });
});
test('studio.eks-request-connector', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const c = await detail(w, await w.register({ source: w.name }));
  expect(Boolean(c.connectorConfig.activationId)).toBe(true);
});
test('studio.eks-request-missing', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  expect(Boolean(await w.read())).toBe(false);
  const read = await w.call('describeCluster', w.name);
  expect(read.found).toBe(false);
  expect(read.missing).toBe('cluster');
});

for (const kind of ['supported', 'default', 'selected']) {
  test(
    kind === 'supported'
      ? 'studio.eks-request-versions'
      : kind === 'default'
        ? 'studio.eks-request-default'
        : 'studio.eks-request-selected',
    async ({ ctx, studio }) => {
      const w = await setup(ctx, studio);
      const { version, previous, next } = await w.versions();
      const selector = kind === 'selected' ? { kind, version } : { kind };
      const filter =
        kind === 'selected' ? { clusterVersions: [version] } : kind === 'default' ? { defaultOnly: true } : {};
      const direct = await pages(async (nextToken) => {
        const result = await w.eks.describeClusterVersions({ ...filter, nextToken });
        return { items: result.clusterVersions, next: result.nextToken };
      });
      const rows = await checkedPages(
        'eks',
        (token) => w.call('describeClusterVersions', selector, token),
        async (nextToken) => (await w.eks.describeClusterVersions({ ...filter, nextToken })).clusterVersions,
      );
      expect(rows).toEqual(direct);
      if (kind !== 'supported') {
        expect(rows).toHaveLength(1);
        if (kind === 'selected') expect(rows[0].clusterVersion).toBe(version);
        else expect(rows[0].defaultVersion).toBe(true);
      } else {
        const c = await w.seed({ ...(await w.base()).input, version });
        expect(rows.some((r) => r.versionStatus === VersionStatus.EXTENDED_SUPPORT)).toBe(true);
        for (const row of rows) {
          const direction =
            row.clusterVersion === previous ? 'rollback' : row.clusterVersion === next ? 'upgrade' : undefined;
          expect(w.api.versionDirection(c.version, row.clusterVersion)).toEqual(direction);
          expect(w.api.isVersionTarget(c.version, row)).toBe(Boolean(direction));
        }
      }
      for (const row of rows) {
        expect(w.api.isSupportedVersion(row)).toBe(row.versionStatus !== VersionStatus.UNSUPPORTED);
        expect(w.api.allowedSupportTypes('create', row)).toEqual(
          row.versionStatus === VersionStatus.EXTENDED_SUPPORT ? ['EXTENDED'] : ['STANDARD', 'EXTENDED'],
        );
        expect(w.api.allowedSupportTypes('edit', row)).toEqual(['STANDARD', 'EXTENDED']);
        expect(w.api.provisionedTiers(row)).toEqual(row.controlPlaneScalingTiers ?? []);
      }
    },
  );
}

for (const trusted of [false, true]) {
  test(trusted ? 'studio.eks-request-trusted' : 'studio.eks-request-roles', async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const roles = [await w.role('connector', 'ssm'), await w.role('other', 'ec2')];
    const choices = await w.load('choices/sources');
    const source = trusted ? choices.connectorRoleChoices(w.e) : choices.clusterRoleChoices(w.e);
    const rows = await pages((token) =>
      w.observed.choices('iam', token, () => source.read(w.e, undefined, token, w.s)),
    );
    for (const role of roles) {
      const row = rows.find((r) => r.arn === role.Arn);
      if (trusted && role === roles[1]) expect(row).toBeUndefined();
      else {
        expect(row).toMatchObject({ name: role.RoleName, path: role.Path, description: role.Description });
        expect(source.optionOf(row)).toEqual({
          value: role.Arn,
          label: role.RoleName,
          description: [role.Arn, role.Path, role.Description].join(' · '),
        });
      }
    }
  });
}

test('studio.eks-request-vpcs', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const { VpcId, label } = await w.network();
  const direct = (await w.ec2.describeVpcs({ VpcIds: [VpcId] })).Vpcs![0];
  const rows = await checkedPages(
    'ec2',
    (token) => w.observed.ec2('DescribeVpcs', token, [], () => w.api.listVpcChoices(w.e, token, w.s)),
    async (NextToken) =>
      (await w.ec2.describeVpcs({ MaxResults: 50, NextToken })).Vpcs?.map((v) => ({
        id: v.VpcId,
        name: v.Tags?.find((t) => t.Key === 'Name')?.Value || undefined,
        cidr: v.CidrBlock,
        isDefault: v.IsDefault === true,
      })),
  );
  expect(rows.find((r) => r.id === VpcId)).toEqual({
    id: VpcId,
    name: label,
    cidr: direct.CidrBlock,
    isDefault: direct.IsDefault,
  });
});

test('studio.eks-request-subnets', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const { VpcId, subnetIds, label } = await w.network();
  await w.network('other');
  const direct = (await w.ec2.describeSubnets({ SubnetIds: subnetIds })).Subnets!;
  const rows = await checkedPages(
    'ec2',
    (token) =>
      w.observed.ec2('DescribeSubnets', token, [['vpc-id', VpcId]], () =>
        w.api.listSubnetChoices(w.e, token, w.s, VpcId),
      ),
    async (NextToken) =>
      (
        await w.ec2.describeSubnets({ MaxResults: 50, NextToken, Filters: [{ Name: 'vpc-id', Values: [VpcId] }] })
      ).Subnets?.map((s) => ({
        id: s.SubnetId,
        name: s.Tags?.find((t) => t.Key === 'Name')?.Value || undefined,
        cidr: s.CidrBlock,
        zone: s.AvailabilityZone,
        vpcId: s.VpcId,
        availableIpAddressCount: s.AvailableIpAddressCount,
      })),
  );
  expect(rows.map((r) => r.id).sort()).toEqual(subnetIds.sort());
  for (const subnet of direct)
    expect(rows.find((r) => r.id === subnet.SubnetId)).toMatchObject({
      name: label,
      zone: subnet.AvailabilityZone,
      cidr: subnet.CidrBlock,
      vpcId: VpcId,
    });
});

for (const text of [undefined, 'front']) {
  test(text ? 'studio.eks-request-group-search' : 'studio.eks-request-groups', async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const { VpcId } = await w.network();
    const id = await w.group(VpcId, 'frontend');
    await w.group(VpcId, 'other');
    await w.group((await w.network('other')).VpcId, 'frontend');
    const source = w.api.securityGroupChoices(w.e, VpcId);
    const rows = await checkedPages(
      'ec2',
      (token) =>
        w.observed.ec2(
          'DescribeSecurityGroups',
          token,
          text
            ? [
                ['vpc-id', VpcId],
                ['group-name', '*' + text + '*'],
              ]
            : [['vpc-id', VpcId]],
          () => source.read(w.e, text, token, w.s),
        ),
      async (NextToken) => {
        const Filters = [{ Name: 'vpc-id', Values: [VpcId] }];
        if (text) Filters.push({ Name: 'group-name', Values: ['*' + text + '*'] });
        const page = await w.ec2.describeSecurityGroups({ MaxResults: 50, NextToken, Filters });
        return page.SecurityGroups?.map((g) => ({
          id: g.GroupId,
          vpcId: g.VpcId,
          name: g.GroupName,
          description: g.Description,
        }));
      },
    );
    const groups = (await w.ec2.describeSecurityGroups({ Filters: [{ Name: 'vpc-id', Values: [VpcId] }] }))
      .SecurityGroups!;
    const direct = groups.filter((g) => !text || g.GroupName!.includes(text));
    expect(rows.map((r) => r.id)).toContain(id);
    expect(rows).toHaveLength(direct.length);
    for (const g of direct)
      expect(rows).toContainEqual({ id: g.GroupId, vpcId: VpcId, name: g.GroupName, description: g.Description });
  });
}

test('studio.eks-request-keys', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const w = await setup(ctx, studio, emulatorPort);
  const enabled = await w.key(),
    disabled = await w.key();
  const AliasName = 'alias/' + w.name;
  await w.kms.createAlias({ AliasName, TargetKeyId: enabled.KeyId });
  await w.kms.disableKey({ KeyId: disabled.KeyId });
  const source = w.api.kmsKeyChoices(w.e);
  const rows = await pages((token) => w.observed.choices('kms', token, () => source.read(w.e, undefined, token, w.s)));
  expect(rows.find((r) => r.arn === enabled.Arn)).toMatchObject({
    id: enabled.KeyId,
    aliases: [AliasName],
    spec: enabled.KeySpec,
    usage: enabled.KeyUsage,
  });
  expect(rows.some((r) => r.arn === disabled.Arn)).toBe(false);
});

test('studio.eks-request-outposts', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const w = await setup(ctx, studio, emulatorPort);
  const o = await w.outpost();
  const rows = await checkedPages(
    'outposts',
    (token) => w.call('listOutposts', token),
    async (NextToken) =>
      (await w.outposts.listOutposts({ MaxResults: 50, NextToken })).Outposts?.map((o) => ({
        arn: o.OutpostArn,
        name: o.Name,
        zone: o.AvailabilityZone,
        lifecycle: o.LifeCycleStatus,
      })),
  );
  expect(rows).toContainEqual({
    arn: o.OutpostArn,
    name: o.Name,
    zone: o.AvailabilityZone,
    lifecycle: o.LifeCycleStatus,
  });
});

for (const text of [undefined, 'large']) {
  test(text ? 'studio.eks-request-type-search' : 'studio.eks-request-types', async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const rows = await checkedPages(
      'ec2',
      (token) =>
        w.observed.ec2('DescribeInstanceTypes', token, text ? [['instance-type', '*' + text + '*']] : [], () =>
          w.api.listInstanceTypeChoices(w.e, text, token, w.s),
        ),
      async (NextToken) => {
        const page = await w.ec2.describeInstanceTypes({
          MaxResults: 50,
          NextToken,
          Filters: text ? [{ Name: 'instance-type', Values: ['*' + text + '*'] }] : undefined,
        });
        return page.InstanceTypes?.map((t) => ({
          type: t.InstanceType,
          vcpus: t.VCpuInfo?.DefaultVCpus,
          memoryMiB: t.MemoryInfo?.SizeInMiB,
          architectures: t.ProcessorInfo?.SupportedArchitectures ?? [],
        }));
      },
    );
    expect(rows.length).toBeGreaterThan(0);
  });
}

test('studio.eks-request-placement', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const name = await w.placement();
  const group = (await w.ec2.describePlacementGroups({ GroupNames: [name] })).PlacementGroups![0];
  expect(
    await w.observed.ec2('DescribePlacementGroups', undefined, [], () => w.api.describePlacementGroups(w.e, w.s)),
  ).toContainEqual({
    name,
    id: group.GroupId,
    state: group.State,
    strategy: group.Strategy,
  });
});
