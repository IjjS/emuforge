import { test, expect } from './support/request-check';
import { setup, settings, sameRefusal, type Data } from './services/eks/requests';
import {
  auto,
  multiple,
  remote,
  empty,
  logs,
  checkLogs,
  overlay,
  gateway,
  apiServer,
  strategy,
  controller,
  components,
} from './services/eks/config';

const cases = [
  'subnets',
  'groups',
  'clear-groups',
  'private',
  'public',
  'cidrs',
  'clear-cidrs',
  'egress',
  'logs',
  'logs-off',
  'auth',
  'auth-api',
  'support',
  'zonal',
  'protect',
  'remote',
  'remote-clear',
  'tier',
  'tier-standard',
  'auto',
  'auto-off',
  'pair',
  'pools',
  'role',
  'gateway',
  'ttl',
  'ports',
  'scoring',
  'resources',
  'threshold',
  'period',
  'combined',
  'combined-refused',
];
for (const kind of cases) {
  test('studio.eks-request-edit-' + kind, async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const { input, VpcId, subnetIds } = await w.base();
    const subnets = [subnetIds[2], subnetIds[1]];
    const pair = async () => (await w.role('node', 'ec2')).Arn!;
    const start: Data = { ...input };
    const network: Data = start.resourcesVpcConfig;
    const patch: Data = {};
    switch (kind) {
      case 'subnets':
        patch.resourcesVpcConfig = { subnetIds: subnets };
        break;
      case 'groups':
      case 'clear-groups':
        network.securityGroupIds = [await w.group(VpcId)];
        patch.resourcesVpcConfig = { securityGroupIds: kind === 'groups' ? [await w.group(VpcId, 'new')] : [] };
        break;
      case 'private':
        network.endpointPublicAccess = true;
        patch.resourcesVpcConfig = { endpointPrivateAccess: true };
        break;
      case 'public':
        Object.assign(network, { endpointPublicAccess: true, endpointPrivateAccess: true });
        patch.resourcesVpcConfig = { endpointPublicAccess: false };
        break;
      case 'cidrs':
      case 'clear-cidrs':
        network.publicAccessCidrs = ['203.0.113.0/24'];
        patch.resourcesVpcConfig = { publicAccessCidrs: kind === 'cidrs' ? ['198.51.100.0/24'] : [] };
        break;
      case 'egress':
        network.controlPlaneEgressMode = 'AWS_MANAGED';
        patch.resourcesVpcConfig = { controlPlaneEgressMode: 'CUSTOMER_ROUTED' };
        break;
      case 'logs':
      case 'logs-off':
        start.logging = logs('api');
        patch.logging = kind === 'logs' ? logs('audit') : logs();
        break;
      case 'auth':
      case 'auth-api':
        start.accessConfig = { authenticationMode: kind === 'auth' ? 'CONFIG_MAP' : 'API_AND_CONFIG_MAP' };
        patch.accessConfig = { authenticationMode: kind === 'auth' ? 'API_AND_CONFIG_MAP' : 'API' };
        break;
      case 'support':
        start.upgradePolicy = { supportType: 'EXTENDED' };
        patch.upgradePolicy = { supportType: 'STANDARD' };
        break;
      case 'zonal':
        start.zonalShiftConfig = { enabled: true };
        patch.zonalShiftConfig = { enabled: false };
        break;
      case 'protect':
        start.deletionProtection = true;
        patch.deletionProtection = false;
        break;
      case 'remote':
      case 'remote-clear':
        start.remoteNetworkConfig = remote;
        patch.remoteNetworkConfig =
          kind === 'remote' ? { ...remote, remoteNodeNetworks: [{ cidrs: ['10.85.0.0/16'] }] } : empty;
        break;
      case 'tier':
      case 'tier-standard': {
        const { tier, version } = await w.versions();
        start.version = version;
        start.controlPlaneScalingConfig = { tier: kind === 'tier' ? 'standard' : tier };
        patch.controlPlaneScalingConfig = { tier: kind === 'tier' ? tier : 'standard' };
        break;
      }
      case 'auto':
        Object.assign(patch, auto(true));
        break;
      case 'auto-off':
        Object.assign(start, auto(true, await pair()));
        Object.assign(patch, auto(false));
        break;
      case 'pair':
        Object.assign(start, auto(true));
        patch.computeConfig = { nodeRoleArn: await pair(), nodePools: ['system'] };
        break;
      case 'pools':
        Object.assign(start, auto(true, await pair()));
        patch.computeConfig = { nodePools: ['general-purpose'] };
        break;
      case 'role':
        Object.assign(start, auto(false, await pair()));
        patch.computeConfig = { nodeRoleArn: (await w.role('new', 'ec2')).Arn };
        break;
      case 'gateway':
        Object.assign(start, auto(false));
        patch.kubernetesNetworkConfig = { elasticLoadBalancing: gateway };
        break;
      case 'ttl':
        patch.kubeApiServerConfig = { eventTtl: apiServer.eventTtl };
        break;
      case 'ports':
        patch.kubeApiServerConfig = { serviceNodePortRange: apiServer.serviceNodePortRange };
        break;
      case 'scoring':
        patch.kubeSchedulerConfig = { nodeResourcesFit: { scoringStrategy: { type: strategy.type } } };
        break;
      case 'resources':
        patch.kubeSchedulerConfig = {
          nodeResourcesFit: { scoringStrategy: { resources: [{ name: 'cpu', weight: 2 }] } },
        };
        break;
      case 'threshold':
        patch.kubeControllerManagerConfig = { podGcControllerConfig: controller.podGcControllerConfig };
        break;
      case 'period':
        patch.kubeControllerManagerConfig = {
          horizontalPodAutoscalerControllerConfig: controller.horizontalPodAutoscalerControllerConfig,
        };
        break;
      case 'combined-refused':
      case 'combined': {
        const { version, tier } = await w.versions();
        Object.assign(start, {
          version,
          accessConfig: { authenticationMode: 'CONFIG_MAP' },
          upgradePolicy: { supportType: 'EXTENDED' },
        });
        Object.assign(patch, auto(true, await pair(), true), components, {
          resourcesVpcConfig: { subnetIds: subnets, endpointPrivateAccess: true },
          logging: logs('api'),
          accessConfig: { authenticationMode: 'API' },
          upgradePolicy: { supportType: 'STANDARD' },
          zonalShiftConfig: { enabled: true },
          remoteNetworkConfig: kind === 'combined-refused' ? multiple : remote,
          controlPlaneScalingConfig: { tier },
          deletionProtection: true,
        });
        break;
      }
      default:
        throw new Error(kind);
    }
    const before = await w.seed({ ...input, ...start });
    if (kind === 'combined-refused') {
      const request = { name: w.name, ...patch };
      await sameRefusal(
        'UpdateClusterConfig',
        () => w.eks.updateClusterConfig(request),
        () => w.call('updateClusterConfig', request),
      );
      expect(settings(await w.active())).toEqual(settings(before));
      return;
    }
    const { isNodeRoleLocked } = await w.load('compute/compute-model');
    if (patch.computeConfig)
      expect(isNodeRoleLocked({ mode: 'edit', cluster: before })).toBe(['auto-off', 'pools'].includes(kind));
    if (kind === 'auto') expect(w.api.autoModeState(before)).toBeUndefined();
    const update = await w.call('updateClusterConfig', { name: w.name, ...patch });
    const done = await w.success(update.id);
    expect(done.type).toBe(update.type);
    const after = await w.active();
    const expected = overlay(settings(before), patch);
    if (patch.logging) {
      checkLogs(after.logging!, patch.logging);
      expected.logging = after.logging;
    }
    if (kind === 'auto') expected.computeConfig.nodePools = [];
    expect(settings(after)).toEqual(expected);
    expect(settings(after)).not.toEqual(settings(before));
    if (kind === 'egress')
      expect(w.api.nextEgressModes(after.resourcesVpcConfig?.controlPlaneEgressMode)).not.toContain('AWS_MANAGED');
    if (patch.accessConfig)
      expect(w.api.nextAuthenticationModes(after.accessConfig?.authenticationMode)).toEqual(
        kind === 'auth' ? ['API'] : [],
      );
    if (patch.computeConfig) {
      expect(w.api.autoModeState(after)).toBe(['auto-off', 'role'].includes(kind) ? 'off' : 'on');
      expect(isNodeRoleLocked({ mode: 'edit', cluster: after })).toBe(['pair', 'pools', 'combined'].includes(kind));
    }
  });
}

test('studio.eks-request-edit-remote-refused', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  const before = await w.seed({ ...(await w.base()).input, remoteNetworkConfig: remote });
  const request = { name: w.name, remoteNetworkConfig: multiple };
  await sameRefusal(
    'UpdateClusterConfig',
    () => w.eks.updateClusterConfig(request),
    () => w.call('updateClusterConfig', request),
  );
  expect(settings(await w.active())).toEqual(settings(before));
});
