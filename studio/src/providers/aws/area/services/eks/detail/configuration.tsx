import type { RemoteNodeNetwork, RemotePodNetwork } from '@aws-sdk/client-eks';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CopyValue } from '../../../components/copy-value';
import { ValueText } from '../../../components/value-text';
import { NONE } from '../activity/parts';
import type { ClusterRecord } from '../requests/clusters';
import { autoModeSwitches } from '../requests/readings';
import { SETTING_COLUMNS } from './columns';
import { FixedText, ListText, SwitchText } from './values';

function Settings({ title, items }: { title: string; items: KeyValuePairsProps.Item[] }) {
  return (
    <Container header={<Header variant="h2">{title}</Header>}>
      <KeyValuePairs {...SETTING_COLUMNS} items={items} />
    </Container>
  );
}

function Networking({ cluster }: { cluster: ClusterRecord }) {
  const { resourcesVpcConfig: vpc, kubernetesNetworkConfig: network } = cluster;
  return (
    <Settings
      title="Networking"
      items={[
        { label: 'VPC', value: <CopyValue label="VPC" kind="name" value={vpc?.vpcId} none={NONE} /> },
        { label: 'Subnets', value: <ListText items={vpc?.subnetIds} kind="name" copyLabel="subnet" /> },
        {
          label: 'Security groups',
          value: <ListText items={vpc?.securityGroupIds} kind="name" copyLabel="security group" />,
        },
        {
          label: 'Cluster security group',
          value: (
            <CopyValue label="Cluster security group" kind="name" value={vpc?.clusterSecurityGroupId} none={NONE} />
          ),
        },
        { label: 'Public access', value: <SwitchText on={vpc?.endpointPublicAccess} /> },
        { label: 'Private access', value: <SwitchText on={vpc?.endpointPrivateAccess} /> },
        { label: 'Public access CIDRs', value: <ListText items={vpc?.publicAccessCidrs} kind="address" /> },
        { label: 'Control plane egress mode', value: <FixedText value={vpc?.controlPlaneEgressMode} /> },
        { label: 'IP family', value: <FixedText value={network?.ipFamily} /> },
        {
          label: 'Service IPv4 range',
          value: <ValueText kind="address" value={network?.serviceIpv4Cidr} none={NONE} />,
        },
        {
          label: 'Service IPv6 range',
          value: <ValueText kind="address" value={network?.serviceIpv6Cidr} none={NONE} />,
        },
      ]}
    />
  );
}

/** The log types of the returned entries that are on, or off. Without such an entry there is nothing to list. */
function logTypes(cluster: ClusterRecord, enabled: boolean): string[] | undefined {
  const entries = cluster.logging?.clusterLogging;
  const types = entries?.filter((entry) => entry.enabled === enabled).flatMap((entry) => entry.types ?? []);
  return !enabled && types?.length === 0 ? undefined : types;
}

function Operation({ cluster }: { cluster: ClusterRecord }) {
  return (
    <Settings
      title="Support, access and protection"
      items={[
        { label: 'Support type', value: <FixedText value={cluster.upgradePolicy?.supportType} /> },
        { label: 'Control plane scaling tier', value: <FixedText value={cluster.controlPlaneScalingConfig?.tier} /> },
        { label: 'Authentication mode', value: <FixedText value={cluster.accessConfig?.authenticationMode} /> },
        { label: 'Zonal shift', value: <SwitchText on={cluster.zonalShiftConfig?.enabled} /> },
        { label: 'Deletion protection', value: <SwitchText on={cluster.deletionProtection} /> },
        { label: 'Enabled log types', value: <ListText items={logTypes(cluster, true)} kind="fixed" /> },
        { label: 'Disabled log types', value: <ListText items={logTypes(cluster, false)} kind="fixed" /> },
      ]}
    />
  );
}

function Compute({ cluster }: { cluster: ClusterRecord }) {
  const { compute, loadBalancing, blockStorage } = autoModeSwitches(cluster);
  const gatewayApi = cluster.kubernetesNetworkConfig?.elasticLoadBalancing?.gatewayApi;
  return (
    <Settings
      title="Compute"
      items={[
        { label: 'Auto Mode compute', value: <SwitchText on={compute} /> },
        { label: 'Auto Mode load balancing', value: <SwitchText on={loadBalancing} /> },
        { label: 'Auto Mode block storage', value: <SwitchText on={blockStorage} /> },
        { label: 'Managed Gateway API definitions', value: <SwitchText on={gatewayApi?.crds?.managed} /> },
        { label: 'Node pools', value: <ListText items={cluster.computeConfig?.nodePools} kind="name" /> },
        {
          label: 'Node role ARN',
          value: <CopyValue label="Node role ARN" value={cluster.computeConfig?.nodeRoleArn} none={NONE} />,
        },
      ]}
    />
  );
}

function ControlPlane({ cluster }: { cluster: ClusterRecord }) {
  const { kubeApiServerConfig: api, kubeControllerManagerConfig: manager } = cluster;
  const scoring = cluster.kubeSchedulerConfig?.nodeResourcesFit?.scoringStrategy;
  const weights = scoring?.resources?.map(({ name, weight }) => `${name ?? NONE}: ${String(weight ?? NONE)}`);
  return (
    <Settings
      title="Control plane components"
      items={[
        { label: 'Event TTL', value: <FixedText value={api?.eventTtl} /> },
        { label: 'Minimum node port', value: <FixedText value={api?.serviceNodePortRange?.minPort} /> },
        { label: 'Maximum node port', value: <FixedText value={api?.serviceNodePortRange?.maxPort} /> },
        { label: 'Scoring type', value: <FixedText value={scoring?.type} /> },
        { label: 'Scoring resources and weights', value: <ListText items={weights} kind="text" /> },
        {
          label: 'Terminated pod threshold',
          value: <FixedText value={manager?.podGcControllerConfig?.terminatedPodGcThreshold} />,
        },
        {
          label: 'Autoscaler sync period',
          value: (
            <FixedText value={manager?.horizontalPodAutoscalerControllerConfig?.horizontalPodAutoscalerSyncPeriod} />
          ),
        },
      ]}
    />
  );
}

type RemoteNetwork = RemoteNodeNetwork | RemotePodNetwork;

/** Each network keeps its own blocks, as it was given. */
function networkItems(kind: 'Node' | 'Pod', networks: readonly RemoteNetwork[] | undefined): KeyValuePairsProps.Item[] {
  if (!networks?.length) {
    return [{ label: `${kind} networks`, value: <ListText items={networks && []} kind="address" /> }];
  }
  return networks.map(({ cidrs }, index) => ({
    label: `${kind} network ${String(index + 1)}`,
    value: <ListText items={cidrs} kind="address" />,
  }));
}

function Placement({ outpost }: { outpost: NonNullable<ClusterRecord['outpostConfig']> }) {
  const { controlPlanePlacement: placement } = outpost;
  return (
    <Settings
      title="Outpost placement"
      items={[
        { label: 'Outposts', value: <ListText items={outpost.outpostArns} kind="address" copyLabel="Outpost ARN" /> },
        { label: 'Control plane instance type', value: <FixedText value={outpost.controlPlaneInstanceType} /> },
        {
          label: 'Control plane placement group',
          value: <ValueText kind="name" value={placement?.groupName} none={NONE} />,
        },
        { label: 'Control plane spread level', value: <FixedText value={placement?.spreadLevel} /> },
        { label: 'etcd instance type', value: <FixedText value={outpost.etcdInstanceType} /> },
        { label: 'etcd spread level', value: <FixedText value={outpost.etcdPlacement?.spreadLevel} /> },
      ]}
    />
  );
}

/** Every returned setting of a managed cluster but its key and tags, in the groups and words of the editor. */
export function Configuration({ cluster }: { cluster: ClusterRecord }) {
  const { remoteNetworkConfig: remote, outpostConfig: outpost } = cluster;
  return (
    <SpaceBetween size="l">
      <Networking cluster={cluster} />
      <Operation cluster={cluster} />
      <Compute cluster={cluster} />
      <ControlPlane cluster={cluster} />
      {remote !== undefined && (
        <Settings
          title="Remote networks"
          items={[...networkItems('Node', remote.remoteNodeNetworks), ...networkItems('Pod', remote.remotePodNetworks)]}
        />
      )}
      {outpost !== undefined && <Placement outpost={outpost} />}
    </SpaceBetween>
  );
}
