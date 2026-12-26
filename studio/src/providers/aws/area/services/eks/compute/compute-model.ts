import type { RoleChoice } from '../../../components/role-choices';
import type { EditorSubject, FieldErrors, SectionModel, UpdateFragment } from '../contracts';
import { autoModeState } from '../requests/readings';
import { changedRows, isBlank, UNSET, type SwitchChoice } from './values';

export type AutoModeChoice = typeof UNSET | 'on' | 'off';

export interface ComputeDraft {
  /** Unset sends no switch: an untouched new cluster, or one whose three switches are absent or differ. */
  autoMode: AutoModeChoice;
  nodePools: readonly string[];
  nodeRole: RoleChoice | undefined;
  managedCrds: SwitchChoice;
}

export type ComputeField = 'nodePools' | `nodePools.${number}` | 'nodeRole';

export const PAIR_RULE = 'Supply both node pools and a node role, or neither.';

/** A returned cluster names its node role by ARN alone. */
function roleOf(arn: string | undefined): RoleChoice | undefined {
  return arn ? { arn, name: arn.slice(arn.lastIndexOf('/') + 1) } : undefined;
}

function initial(subject: EditorSubject): ComputeDraft {
  if (subject.mode === 'create') return { autoMode: UNSET, nodePools: [], nodeRole: undefined, managedCrds: UNSET };
  const { computeConfig, kubernetesNetworkConfig } = subject.cluster;
  const managed = kubernetesNetworkConfig?.elasticLoadBalancing?.gatewayApi?.crds?.managed;
  return {
    autoMode: autoModeState(subject.cluster) ?? UNSET,
    nodePools: computeConfig?.nodePools ?? [],
    nodeRole: roleOf(computeConfig?.nodeRoleArn),
    managedCrds: managed === undefined ? UNSET : managed ? 'true' : 'false',
  };
}

function poolsChanged(start: ComputeDraft, draft: ComputeDraft): boolean {
  return changedRows(start.nodePools, draft.nodePools, (a, b) => a === b);
}

function roleChanged(start: ComputeDraft, draft: ComputeDraft): boolean {
  return start.nodeRole?.arn !== draft.nodeRole?.arn;
}

/** EKS refuses another role while compute is on, even in the request that turns it off. */
export function isNodeRoleLocked(subject: EditorSubject): boolean {
  if (subject.mode === 'create') return false;
  const { enabled, nodeRoleArn } = subject.cluster.computeConfig ?? {};
  return enabled === true && Boolean(nodeRoleArn);
}

function errors(subject: EditorSubject, draft: ComputeDraft): FieldErrors<ComputeField> {
  const start = initial(subject);
  const pools = poolsChanged(start, draft);
  if (!pools && !roleChanged(start, draft)) return {};

  const found: FieldErrors<ComputeField> = {};
  if (pools) {
    draft.nodePools.forEach((name, index) => {
      if (isBlank(name)) found[`nodePools.${index}`] = 'Enter node pool name.';
    });
  }
  const hasPools = draft.nodePools.length > 0;
  if (hasPools && draft.nodeRole === undefined) found.nodeRole = PAIR_RULE;
  if (!hasPools && draft.nodeRole !== undefined) found.nodePools = PAIR_RULE;
  return found;
}

function changes(start: ComputeDraft, draft: ComputeDraft): UpdateFragment {
  // The three switches are one value: all of them, or none.
  const enabled = draft.autoMode === start.autoMode || draft.autoMode === UNSET ? undefined : draft.autoMode === 'on';
  const switches = enabled !== undefined && { enabled };
  const compute = {
    ...switches,
    ...(poolsChanged(start, draft) && { nodePools: [...draft.nodePools] }),
    ...(roleChanged(start, draft) && draft.nodeRole !== undefined && { nodeRoleArn: draft.nodeRole.arn }),
  };
  const loadBalancing = {
    ...switches,
    ...(draft.managedCrds !== start.managedCrds &&
      draft.managedCrds !== UNSET && { gatewayApi: { crds: { managed: draft.managedCrds === 'true' } } }),
  };
  return {
    ...(Object.keys(compute).length > 0 && { computeConfig: compute }),
    ...(Object.keys(loadBalancing).length > 0 && {
      kubernetesNetworkConfig: { elasticLoadBalancing: loadBalancing },
    }),
    ...(switches && { storageConfig: { blockStorage: switches } }),
  };
}

export const computeModel: SectionModel<ComputeDraft, ComputeField> = {
  initial,
  isChanged: (start, draft) =>
    draft.autoMode !== start.autoMode ||
    draft.managedCrds !== start.managedCrds ||
    poolsChanged(start, draft) ||
    roleChanged(start, draft),
  errors,
  createFragment: (draft) => changes(initial({ mode: 'create' }), draft),
  updateFragment: changes,
  confirmations: () => [],
};
