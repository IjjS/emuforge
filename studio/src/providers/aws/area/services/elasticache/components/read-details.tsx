import type { CacheNode, PendingModifiedValues } from '@aws-sdk/client-elasticache';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';

import { creationDateText } from '../../../components/format-date';
import type { CacheCluster } from '../api';
import { ReadCopy, ReadFields, ReadStatus, ReadValue, type ReadField } from './read-value';

function RebootIds({ ids }: { ids: string[] | undefined }) {
  if (ids === undefined) return '-';
  if (ids.length === 0) return 'None';
  return (
    <SpaceBetween size="xxs">
      {ids.map((id, index) => (
        <ReadCopy key={index} label="Node needing reboot" value={id} />
      ))}
    </SpaceBetween>
  );
}

export function ClusterDetails({ cluster }: { cluster: CacheCluster }) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Configuration</Header>}>
        <ReadFields
          fields={[
            { label: 'Cluster ID', value: cluster.CacheClusterId, copy: true },
            { label: 'Status', value: cluster.CacheClusterStatus, status: true },
            { label: 'Created', value: creationDateText(cluster.CacheClusterCreateTime) },
            { label: 'Engine', value: cluster.Engine },
            { label: 'Engine version', value: cluster.EngineVersion },
            { label: 'Node type', value: cluster.CacheNodeType },
            { label: 'Nodes', value: cluster.NumCacheNodes },
            { label: 'Replication group', value: cluster.ReplicationGroupId, copy: true },
            { label: 'ARN', value: cluster.ARN, copy: true, kind: 'address' },
          ]}
        />
      </Container>
      <Container header={<Header variant="h2">Network and security</Header>}>
        <SpaceBetween size="l">
          <ReadFields
            fields={[
              {
                label: 'Configuration endpoint',
                value: cluster.ConfigurationEndpoint?.Address,
                copy: true,
                kind: 'address',
              },
              { label: 'Configuration port', value: cluster.ConfigurationEndpoint?.Port },
              { label: 'Preferred Availability Zone', value: cluster.PreferredAvailabilityZone },
              { label: 'Subnet group', value: cluster.CacheSubnetGroupName, copy: true },
              { label: 'Network type', value: cluster.NetworkType },
              { label: 'IP discovery', value: cluster.IpDiscovery },
              { label: 'Transit encryption', value: cluster.TransitEncryptionEnabled },
              { label: 'Transit encryption mode', value: cluster.TransitEncryptionMode },
              { label: 'At-rest encryption', value: cluster.AtRestEncryptionEnabled },
              { label: 'Auth token enabled', value: cluster.AuthTokenEnabled },
              { label: 'Auth token last changed', value: creationDateText(cluster.AuthTokenLastModifiedDate) },
            ]}
          />
          <Table
            variant="embedded"
            header={<Header variant="h3">Security groups</Header>}
            items={cluster.SecurityGroups ?? []}
            wrapLines
            columnDefinitions={[
              {
                id: 'id',
                header: 'Security group ID',
                isRowHeader: true,
                cell: (row) => <ReadCopy label="Security group ID" value={row.SecurityGroupId} />,
              },
              { id: 'status', header: 'Status', cell: (row) => <ReadValue value={row.Status} /> },
            ]}
            empty={<Box textAlign="center">No security groups reported</Box>}
          />
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Parameters and pending changes</Header>}>
        <SpaceBetween size="l">
          <ReadFields
            fields={[
              { label: 'Parameter group', value: cluster.CacheParameterGroup?.CacheParameterGroupName, copy: true },
              { label: 'Parameter apply status', value: cluster.CacheParameterGroup?.ParameterApplyStatus },
            ]}
          />
          <SpaceBetween size="xs">
            <Box variant="h3">Nodes needing reboot</Box>
            <RebootIds ids={cluster.CacheParameterGroup?.CacheNodeIdsToReboot} />
          </SpaceBetween>
          <PendingChanges pending={cluster.PendingModifiedValues} />
        </SpaceBetween>
      </Container>
      <Table<CacheNode>
        header={<Header variant="h2">Cache nodes</Header>}
        items={cluster.CacheNodes ?? []}
        wrapLines
        columnDefinitions={[
          {
            id: 'id',
            header: 'Node ID',
            isRowHeader: true,
            cell: (node) => <ReadCopy label="Node ID" value={node.CacheNodeId} />,
          },
          {
            id: 'status',
            header: 'Status',
            minWidth: '16ch',
            cell: (node) => <ReadStatus value={node.CacheNodeStatus} />,
          },
          {
            id: 'zone',
            header: 'Availability Zone',
            cell: (node) => <ReadValue value={node.CustomerAvailabilityZone} />,
          },
          {
            id: 'endpoint',
            header: 'Endpoint',
            cell: (node) => <ReadCopy label="Node endpoint" value={node.Endpoint?.Address} kind="address" />,
          },
          { id: 'port', header: 'Port', cell: (node) => <ReadValue value={node.Endpoint?.Port} /> },
          {
            id: 'parameter-status',
            header: 'Parameter status',
            cell: (node) => <ReadValue value={node.ParameterGroupStatus} />,
          },
        ]}
        empty={<Box textAlign="center">No nodes reported</Box>}
      />
    </SpaceBetween>
  );
}

function PendingChanges({ pending }: { pending: PendingModifiedValues | undefined }) {
  const fields = (
    [
      { label: 'Node count', value: pending?.NumCacheNodes },
      { label: 'Nodes to remove', value: pending?.CacheNodeIdsToRemove?.join(', '), kind: 'name' },
      { label: 'Engine version', value: pending?.EngineVersion },
      { label: 'Node type', value: pending?.CacheNodeType },
      { label: 'Auth token status', value: pending?.AuthTokenStatus },
      { label: 'Transit encryption', value: pending?.TransitEncryptionEnabled },
      { label: 'Transit encryption mode', value: pending?.TransitEncryptionMode },
      { label: 'Scale percentage', value: pending?.ScaleConfig?.ScalePercentage },
      { label: 'Scale interval (minutes)', value: pending?.ScaleConfig?.ScaleIntervalMinutes },
    ] satisfies ReadField[]
  ).filter(({ value }) => value !== undefined && value !== '');
  const deliveries = pending?.LogDeliveryConfigurations ?? [];
  return (
    <SpaceBetween size="s">
      <Box variant="h3">Pending changes</Box>
      {fields.length > 0 && <ReadFields fields={fields} />}
      {deliveries.length > 0 && (
        <Table
          variant="embedded"
          header={<Header variant="h3">Pending log delivery</Header>}
          items={deliveries}
          wrapLines
          columnDefinitions={[
            { id: 'log-type', header: 'Log type', cell: (row) => <ReadValue value={row.LogType} /> },
            { id: 'format', header: 'Log format', cell: (row) => <ReadValue value={row.LogFormat} /> },
            { id: 'destination', header: 'Destination type', cell: (row) => <ReadValue value={row.DestinationType} /> },
            {
              id: 'log-group',
              header: 'CloudWatch log group',
              cell: (row) => (
                <ReadCopy label="Log group" value={row.DestinationDetails?.CloudWatchLogsDetails?.LogGroup} />
              ),
            },
            {
              id: 'delivery-stream',
              header: 'Firehose delivery stream',
              cell: (row) => (
                <ReadCopy
                  label="Delivery stream"
                  value={row.DestinationDetails?.KinesisFirehoseDetails?.DeliveryStream}
                />
              ),
            },
          ]}
        />
      )}
      {fields.length === 0 && deliveries.length === 0 && (
        <Box color="text-body-secondary">No pending changes reported</Box>
      )}
    </SpaceBetween>
  );
}
