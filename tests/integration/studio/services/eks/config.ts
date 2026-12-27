import { expect } from '../../support/check';
import type { Data } from './requests';

export const multiple = {
  remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16', '10.81.0.0/16'] }, { cidrs: ['10.82.0.0/16'] }],
  remotePodNetworks: [{ cidrs: ['10.83.0.0/16'] }, { cidrs: ['10.84.0.0/16'] }],
};
export const remote = {
  remoteNodeNetworks: [{ cidrs: multiple.remoteNodeNetworks.flatMap((g) => g.cidrs) }],
  remotePodNetworks: [{ cidrs: multiple.remotePodNetworks.flatMap((g) => g.cidrs) }],
};
export const empty = { remoteNodeNetworks: [], remotePodNetworks: [] };
export const gateway = { gatewayApi: { crds: { managed: true } } };
export function auto(enabled: boolean, nodeRoleArn?: string, crds = false) {
  return {
    computeConfig: { enabled, ...(nodeRoleArn ? { nodeRoleArn, nodePools: ['system'] } : {}) },
    kubernetesNetworkConfig: { elasticLoadBalancing: { enabled, ...(crds ? gateway : {}) } },
    storageConfig: { blockStorage: { enabled } },
  };
}
export const apiServer = { eventTtl: '30m', serviceNodePortRange: { minPort: 20000, maxPort: 22000 } };
export const strategy = {
  type: 'MostAllocated',
  resources: [
    { name: 'cpu', weight: 5 },
    { name: 'memory', weight: 3 },
  ],
};
export const controller = {
  podGcControllerConfig: { terminatedPodGcThreshold: 11000 },
  horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '12s' },
};
export const components = {
  kubeApiServerConfig: apiServer,
  kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy: strategy } },
  kubeControllerManagerConfig: controller,
};
export function logs(...types: string[]) {
  return { clusterLogging: types.length ? [{ enabled: true, types }] : [] };
}
export function checkLogs(actual: Data, requested: Data) {
  const enabled = (config: Data) =>
    config.clusterLogging.flatMap((group: Data) => (group.enabled ? group.types : [])).sort();
  expect(enabled(actual)).toEqual(enabled(requested));
}

// Nested patch members merge, arrays replace. Use the direct pre-change record for every omitted sibling.
export function overlay(before: Data, patch: Data) {
  const result = { ...before };
  for (const [key, value] of Object.entries(patch)) {
    result[key] = value && typeof value === 'object' && !Array.isArray(value) ? overlay(before?.[key], value) : value;
  }
  return result;
}
