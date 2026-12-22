import type { AuthTokenUpdateStrategyType, AZMode, IpDiscovery } from '@aws-sdk/client-elasticache';
import { useState } from 'react';

import type { SecurityGroupChoice } from '../../components/security-group-choices';
import type { AvailabilityZone } from '../../lib/ec2-availability-zones';
import type { CacheCluster } from './api';
import { isMemcached, isSecurityGroupInVpc, securityGroupsShareVpc } from './choice-api';
import type { OrderedZones, Placement } from './components/form-placement-fields';
import { positiveInteger } from './create-api';
import { clusterChanges, clusterSecurityIds, sameIds, type NodeTypeChoice } from './modify-api';
import { useModifyEngine } from './modify-engine';
import { cacheNodeChoices, useGrowthZones, useHeldSubnet, useReplacementGroups } from './modify-queries';

export const COUNT_RULE = 'Enter a whole number of at least 1.';
export const GROUP_RULE = 'Choose at least one security group to replace the current selection.';
export const ZONE_RULE = 'Choose one zone for each node.';

export function useModifyFields(endpoint: string | undefined, start: CacheCluster, latest: CacheCluster | undefined) {
  const engine = useModifyEngine(endpoint, start);
  const [startType] = useState<NodeTypeChoice | undefined>(() =>
    start.CacheNodeType ? { type: start.CacheNodeType, directions: [] } : undefined,
  );
  const [nodeType, setNodeType] = useState(startType);
  const [countText, setCountText] = useState(start.NumCacheNodes?.toString() ?? '');
  const [chosenNodes, setChosenNodes] = useState<string[]>([]);
  const [mode, setMode] = useState<AZMode>();
  const [placement, setPlacement] = useState<Placement>();
  const [chosenZones, setChosenZones] = useState<OrderedZones>({});
  const [groups, setGroups] = useState<SecurityGroupChoice[]>(() => clusterSecurityIds(start).map((id) => ({ id })));
  const [discovery, setDiscovery] = useState<IpDiscovery | undefined>(start.IpDiscovery);
  const [strategy, setStrategy] = useState<AuthTokenUpdateStrategyType>();
  const currentCount = start.NumCacheNodes;
  const resize = isMemcached(start.Engine) && currentCount !== undefined && !engine.engineChanged;
  const count = positiveInteger(countText);
  const countChanged = resize && countText !== currentCount?.toString();
  const difference = resize && count !== undefined && currentCount !== undefined ? count - currentCount : 0;
  const added = Math.max(0, difference);
  const removed = Math.max(0, -difference);

  const subnetCheck = useHeldSubnet(endpoint, start.CacheSubnetGroupName);
  const subnet = subnetCheck.data ?? undefined;
  const subnetBlocked = start.CacheSubnetGroupName !== undefined && subnet === undefined;
  const discoveryBlocked = subnetBlocked && start.NetworkType === undefined;
  const explicit = added > 0 && placement === 'per-node';
  const zoneCheck = useGrowthZones(endpoint, subnet, explicit && !subnetBlocked);

  const nodeOptions = cacheNodeChoices(latest);
  const nodeIds = chosenNodes.filter((id) => nodeOptions.some((node) => node.CacheNodeId === id));
  if (latest !== undefined && nodeIds.length !== chosenNodes.length) setChosenNodes(nodeIds);
  if (zoneCheck.data !== undefined) {
    const available = zoneCheck.data;
    const valid = Object.fromEntries(
      Object.entries(chosenZones).filter(([, zone]) => available.some(({ name }) => name === zone?.name)),
    );
    if (Object.keys(valid).length !== Object.keys(chosenZones).length) setChosenZones(valid);
  }

  const ids = groups.map(({ id }) => id);
  const securityChanged = !sameIds(ids, clusterSecurityIds(start));
  const groupCheck = useReplacementGroups(endpoint, subnet?.VpcId, groups, securityChanged && !subnetBlocked);
  const effectiveGroups = groupCheck.data ?? groups;
  const groupError = securityChanged
    ? ids.length === 0
      ? GROUP_RULE
      : effectiveGroups.some((group) => !isSecurityGroupInVpc(group, subnet?.VpcId)) ||
          !securityGroupsShareVpc(effectiveGroups)
        ? 'Choose security groups in one VPC.'
        : undefined
    : undefined;
  const zoneError = explicit && Object.keys(chosenZones).length !== added;
  const countError = countChanged && count === undefined ? COUNT_RULE : undefined;
  const nodeError =
    removed > 0 && nodeIds.length !== removed ? `Select ${String(removed)} nodes to remove.` : undefined;

  function changeCount(value: string) {
    const next = positiveInteger(value);
    const change = next !== undefined && currentCount !== undefined ? next - currentCount : 0;
    setCountText(value);
    if (next !== undefined) {
      setChosenNodes((previous) => previous.slice(0, Math.max(0, -change)));
      setChosenZones((previous) =>
        Object.fromEntries(Object.entries(previous).filter(([index]) => Number(index) < change)),
      );
      if (change <= 0) {
        setMode(undefined);
        setPlacement(undefined);
      }
    }
  }

  function changeZone(index: number, zone: AvailabilityZone | undefined) {
    setChosenZones((previous) =>
      zone === undefined
        ? Object.fromEntries(Object.entries(previous).filter(([key]) => Number(key) !== index))
        : { ...previous, [index]: zone },
    );
  }

  const changes = clusterChanges(
    start,
    {
      Engine: engine.engine?.Engine,
      EngineVersion: engine.version?.EngineVersion,
      CacheParameterGroupName: engine.group?.CacheParameterGroupName,
      CacheNodeType: nodeType?.type,
      NumCacheNodes: resize ? count : undefined,
      SecurityGroupIds: ids,
      IpDiscovery: discovery,
      AZMode: mode,
      NewAvailabilityZones:
        explicit && !zoneError
          ? Object.values(chosenZones).flatMap((zone) => (zone === undefined ? [] : [zone.name]))
          : undefined,
      CacheNodeIdsToRemove: removed > 0 ? nodeIds : undefined,
      AuthTokenUpdateStrategy: strategy,
    },
    engine.current.data?.EngineVersion,
  );
  return {
    engine,
    startType,
    nodeType,
    setNodeType,
    countText,
    changeCount,
    resize,
    countError,
    nodeOptions,
    nodeIds: latest === undefined ? chosenNodes : nodeIds,
    setChosenNodes,
    nodeError,
    removed,
    mode,
    setMode,
    placement,
    setPlacement,
    explicit,
    chosenZones,
    changeZone,
    zoneError,
    added,
    zoneCheck,
    subnet,
    subnetCheck,
    subnetBlocked,
    discoveryBlocked,
    groups: effectiveGroups,
    setGroups,
    groupCheck,
    groupError,
    discovery,
    setDiscovery,
    strategy,
    setStrategy,
    changes,
    differs: Object.keys(changes).length > 0 || groupError !== undefined || countError !== undefined,
    blocked:
      engine.blocked ||
      countError !== undefined ||
      nodeError !== undefined ||
      zoneError ||
      (explicit && (subnetBlocked || zoneCheck.checking || zoneCheck.failure !== undefined)) ||
      groupError !== undefined ||
      groupCheck.checking ||
      groupCheck.failure !== undefined ||
      (subnetBlocked && securityChanged) ||
      (discoveryBlocked && discovery !== start.IpDiscovery),
  };
}
