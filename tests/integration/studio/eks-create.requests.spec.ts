import { test, expect, ownEmulatorStudio } from './support/request-check';
import { directPost } from './support/aws-clients-general';
import { setup, detail, settings, refusal, sameRefusal, type Data, type Fixture } from './services/eks/requests';
import { auto, multiple, remote, empty, logs, checkLogs, gateway, components } from './services/eks/config';
import type { Ctx } from './support/check';

async function create(ctx: Ctx, w: Fixture, kind: string, port = ctx.emulatorPort) {
  const { input, VpcId } = await w.base(kind === 'compute');
  const request: Data = { ...input };
  if (kind === 'duplicate') {
    const existing = await w.seed(input);
    await refusal(w.call('createCluster', input), 'CreateCluster');
    const after = await w.active();
    expect(after.arn).toBe(existing.arn);
    expect(after.createdAt).toEqual(existing.createdAt);
    expect(settings(after)).toEqual(settings(existing));
    return;
  }
  if (kind === 'create-gateway') {
    const peer = await w.seed({ ...input, name: w.name + '-peer' });
    request.kubernetesNetworkConfig = { elasticLoadBalancing: gateway };
    w.track();
    const result = await w.call('createCluster', request);
    expect(result.name).toBe(input.name);
    const stored = await w.active();
    expect(stored.kubernetesNetworkConfig?.elasticLoadBalancing).toEqual({
      ...peer.kubernetesNetworkConfig?.elasticLoadBalancing,
      ...gateway,
    });
    expect(stored.computeConfig).toEqual(peer.computeConfig);
    expect(stored.storageConfig).toEqual(peer.storageConfig);
    return;
  }
  if (kind === 'configured' || kind === 'configured-refused' || kind === 'create-composed') {
    const { version, tier } = await w.versions();
    Object.assign(request, {
      version,
      resourcesVpcConfig: {
        ...input.resourcesVpcConfig,
        securityGroupIds: [await w.group(VpcId)],
        endpointPublicAccess: true,
        endpointPrivateAccess: true,
        publicAccessCidrs: ['203.0.113.0/24', '198.51.100.0/24'],
        controlPlaneEgressMode: 'CUSTOMER_ROUTED',
      },
      kubernetesNetworkConfig: { ipFamily: 'ipv4', serviceIpv4Cidr: '10.100.0.0/16' },
      logging: logs('api', 'audit'),
      accessConfig: { authenticationMode: 'API', bootstrapClusterCreatorAdminPermissions: true },
      upgradePolicy: { supportType: 'STANDARD' },
      deletionProtection: true,
      zonalShiftConfig: { enabled: true },
      remoteNetworkConfig: kind === 'configured-refused' ? multiple : remote,
      controlPlaneScalingConfig: { tier },
      tags: { source: w.name, blank: '' },
      encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: (await w.key()).Arn } }],
    });
  }
  if (kind === 'compute' || kind === 'create-composed') {
    const switches = auto(true, (await w.role('node', 'ec2')).Arn!, true);
    Object.assign(request, components, switches, {
      kubernetesNetworkConfig: {
        ...(request.kubernetesNetworkConfig ?? { ipFamily: 'ipv6' }),
        ...switches.kubernetesNetworkConfig,
      },
    });
    if (kind === 'compute')
      Object.assign(request, {
        accessConfig: { authenticationMode: 'API_AND_CONFIG_MAP', bootstrapClusterCreatorAdminPermissions: false },
        upgradePolicy: { supportType: 'EXTENDED' },
      });
  }
  if (kind === 'off')
    Object.assign(request, auto(false, undefined, true), {
      logging: logs(),
      remoteNetworkConfig: empty,
      deletionProtection: false,
      zonalShiftConfig: { enabled: false },
    });
  if (kind === 'auto') Object.assign(request, auto(true));
  if (kind.startsWith('outpost') || kind === 'create-composed') {
    const outpost = await w.outpost();
    const types = (await w.ec2.describeInstanceTypes({ MaxResults: 50 })).InstanceTypes!;
    request.outpostConfig = { outpostArns: [outpost.OutpostArn], controlPlaneInstanceType: types[0].InstanceType };
    if (kind !== 'outpost-minimal')
      Object.assign(request.outpostConfig, {
        etcdInstanceType: types[1].InstanceType,
        controlPlanePlacement: { groupName: await w.placement(), spreadLevel: 'host' },
        etcdPlacement: { spreadLevel: 'rack' },
      });
  }
  w.track();
  if (request.outpostConfig || kind === 'configured-refused') {
    await sameRefusal(
      'CreateCluster',
      () => w.eks.createCluster({ ...input, ...request }),
      () => w.call('createCluster', request),
    );
    expect(Boolean(await w.read())).toBe(false);
    if (kind !== 'create-composed') return;
    // The same settings without placement are a separate positive case.
    delete request.outpostConfig;
  }
  const accepted = await w.call('createCluster', request);
  expect(accepted.name).toBe(w.name);
  const stored = await w.active();
  expect(accepted.arn).toBe(stored.arn);
  const { logging, accessConfig, ...expected } = request;
  expect(settings(stored)).toMatchObject(expected);
  if (logging) checkLogs(stored.logging!, logging);
  if (request.tags) expect(stored.tags).toEqual(request.tags);
  if (accessConfig) {
    expect(stored.accessConfig?.authenticationMode).toBe(accessConfig.authenticationMode);
    const { accessEntries, nextToken } = await w.eks.listAccessEntries({ clusterName: w.name });
    const caller = await directPost(ctx, port, 'sts', 'Action=GetCallerIdentity&Version=2011-06-15', {
      'content-type': 'application/x-www-form-urlencoded',
    });
    if ('error' in caller) throw new Error('Caller lookup failed');
    const arn = /<Arn>([^<]+)<\/Arn>/.exec(caller.body)?.[1];
    expect(arn).toBeTruthy();
    const principals = accessConfig.bootstrapClusterCreatorAdminPermissions ? [arn] : [];
    if (accessConfig.authenticationMode === 'API') {
      const [, partition, , , account] = arn!.split(':');
      principals.push(`arn:${partition}:iam::${account}:role/aws-service-role/eks.amazonaws.com/AWSServiceRoleForAmazonEKS`);
    }
    expect(nextToken).toBeFalsy();
    expect(accessEntries?.sort()).toEqual(principals.sort());
  }
  const c = await detail(w, stored);
  if (request.computeConfig) {
    expect(w.api.autoModeState(c)).toBe(kind === 'off' ? 'off' : 'on');
    expect(c.computeConfig.nodePools).toEqual(request.computeConfig.nodePools ?? []);
  }
  if (kind === 'minimal') {
    const defaults = settings(accepted);
    const actual = settings(stored);
    delete defaults.accessConfig.bootstrapClusterCreatorAdminPermissions;
    delete actual.resourcesVpcConfig!.clusterSecurityGroupId;
    expect(actual).toEqual(defaults);
  }
}
for (const kind of ['minimal', 'compute', 'off', 'auto', 'duplicate', 'create-gateway']) {
  test('studio.eks-request-' + kind, async ({ ctx, studio }) => create(ctx, await setup(ctx, studio), kind));
}
for (const kind of ['configured', 'configured-refused', 'create-composed', 'outpost-minimal', 'outpost-full']) {
  test('studio.eks-request-' + kind, async ({ ctx }) => {
    const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
    await create(ctx, await setup(ctx, studio, emulatorPort), kind, emulatorPort);
  });
}
