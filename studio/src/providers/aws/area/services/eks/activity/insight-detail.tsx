import type { InsightResourceDetail } from '@aws-sdk/client-eks';
import Box from '@cloudscape-design/components/box';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';

import { CopyValue } from '../../../components/copy-value';
import { ValueText } from '../../../components/value-text';
import { IDENTITY_COLUMNS } from '../detail/columns';
import type { InsightRecord } from '../requests/insights';
import { DateText, EmptyRecordList, NONE, StatusText } from './parts';
import { insightStatusType } from './status';

function AffectedResources({ resources }: { resources: readonly InsightResourceDetail[] }) {
  if (resources.length === 0) return <EmptyRecordList title="Affected resources" none="No affected resources" />;
  return (
    <Table
      variant="embedded"
      ariaLabels={{ tableLabel: 'Affected resources' }}
      header={<Box variant="h4">Affected resources</Box>}
      items={resources}
      wrapLines
      columnDefinitions={[
        {
          id: 'arn',
          header: 'ARN',
          minWidth: 200,
          cell: ({ arn }) => <ValueText kind="address" value={arn} none={NONE} />,
        },
        {
          id: 'uri',
          header: 'Kubernetes resource',
          minWidth: 160,
          cell: ({ kubernetesResourceUri }) => <ValueText kind="address" value={kubernetesResourceUri} none={NONE} />,
        },
        {
          id: 'status',
          header: 'Status',
          minWidth: 130,
          cell: ({ insightStatus }) => <StatusText status={insightStatus?.status} typeOf={insightStatusType} />,
        },
        {
          id: 'reason',
          header: 'Reason',
          minWidth: 200,
          cell: ({ insightStatus }) => <ValueText kind="text" value={insightStatus?.reason} none={NONE} />,
        },
      ]}
    />
  );
}

/** One insight as returned. A resource list the emulator left out is not shown as an empty one. */
export function InsightFields({ insight }: { insight: InsightRecord }) {
  return (
    <SpaceBetween size="m">
      <KeyValuePairs
        {...IDENTITY_COLUMNS}
        items={[
          { label: 'Name', value: <ValueText kind="text" value={insight.name} none={NONE} /> },
          { label: 'Insight ID', value: <CopyValue label="Insight ID" kind="name" value={insight.id} /> },
          { label: 'Category', value: <ValueText kind="fixed" value={insight.category} none={NONE} /> },
          {
            label: 'Kubernetes version',
            value: <ValueText kind="fixed" value={insight.kubernetesVersion} none={NONE} />,
          },
          { label: 'Status', value: <StatusText status={insight.insightStatus?.status} typeOf={insightStatusType} /> },
          { label: 'Last refresh', value: <DateText date={insight.lastRefreshTime} /> },
          { label: 'Last transition', value: <DateText date={insight.lastTransitionTime} /> },
        ]}
      />
      <KeyValuePairs
        items={[
          { label: 'Reason', value: <ValueText kind="text" value={insight.insightStatus?.reason} none={NONE} /> },
          { label: 'Recommendation', value: <ValueText kind="text" value={insight.recommendation} none={NONE} /> },
          { label: 'Description', value: <ValueText kind="text" value={insight.description} none={NONE} /> },
        ]}
      />
      {insight.resources !== undefined && <AffectedResources resources={insight.resources} />}
    </SpaceBetween>
  );
}
