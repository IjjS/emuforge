import type { AuthenticationMode, ControlPlaneEgressModeType, Update } from '@aws-sdk/client-eks';

import type { ClusterRecord } from './clusters';

// What the screens decide from a returned cluster or update. Request checks apply these to real answers.

export type RegisteredCluster = ClusterRecord & { connectorConfig: NonNullable<ClusterRecord['connectorConfig']> };

/** A connector identifies a registration of an outside cluster. Every other cluster is managed. */
export function isRegisteredCluster(cluster: ClusterRecord): cluster is RegisteredCluster {
  return cluster.connectorConfig !== undefined;
}

export const AUTHENTICATION_MODES = [
  'CONFIG_MAP',
  'API_AND_CONFIG_MAP',
  'API',
] as const satisfies readonly AuthenticationMode[];

/** The modes a cluster can move to. A change only goes forward, and can skip the middle mode. */
export function nextAuthenticationModes(current: AuthenticationMode | undefined): readonly AuthenticationMode[] {
  const at = AUTHENTICATION_MODES.findIndex((mode) => mode === current);
  return at < 0 ? [] : AUTHENTICATION_MODES.slice(at + 1);
}

export const EGRESS_MODES = [
  'AWS_MANAGED',
  'CUSTOMER_ROUTED',
  'CUSTOMER_ISOLATED',
] as const satisfies readonly ControlPlaneEgressModeType[];

/** The other modes a cluster can move to. Customer routing cannot go straight back to managed egress. */
export function nextEgressModes(
  current: ControlPlaneEgressModeType | undefined,
): readonly ControlPlaneEgressModeType[] {
  return EGRESS_MODES.filter((mode) => mode !== current && !(current === 'CUSTOMER_ROUTED' && mode === 'AWS_MANAGED'));
}

/** The three switches of Auto Mode, which EKS takes only together. */
export function autoModeSwitches(cluster: ClusterRecord) {
  return {
    compute: cluster.computeConfig?.enabled,
    loadBalancing: cluster.kubernetesNetworkConfig?.elasticLoadBalancing?.enabled,
    blockStorage: cluster.storageConfig?.blockStorage?.enabled,
  };
}

/** `undefined` for a switch that is absent or differs from the others. */
export function autoModeState(cluster: ClusterRecord): 'on' | 'off' | undefined {
  const switches = Object.values(autoModeSwitches(cluster));
  if (switches.every((enabled) => enabled === true)) return 'on';
  if (switches.every((enabled) => enabled === false)) return 'off';
  return undefined;
}

export function canCancelRollback(cluster: ClusterRecord, update: Update): boolean {
  return update.type === 'VersionRollback' && update.status === 'InProgress' && autoModeState(cluster) === 'on';
}
