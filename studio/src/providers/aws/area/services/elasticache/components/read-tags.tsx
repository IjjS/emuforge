import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Table from '@cloudscape-design/components/table';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import type { useClusterTags } from '../queries';
import { ClusterReadFailure } from './read-failure';
import { ReadValue } from './read-value';

export function ClusterTags({
  arn,
  connection,
  reading,
}: {
  arn: string | undefined;
  connection: AreaConnection;
  reading: ReturnType<typeof useClusterTags>;
}) {
  const rows = (reading.value ?? []).map((tag, index) => ({ ...tag, index }));
  return (
    <Table
      header={<Header variant="h2">Tags</Header>}
      items={rows}
      trackBy="index"
      wrapLines
      loading={reading.loading}
      loadingText="Loading tags"
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '30ch',
          cell: (tag) => <NameText name={tag.Key} none="-" />,
        },
        {
          id: 'value',
          header: 'Value',
          cell: (tag) => (tag.Value === '' ? '' : <ReadValue value={tag.Value} kind="text" />),
        },
      ]}
      empty={
        reading.failure === undefined ? (
          <Box textAlign="center">{arn ? 'No tags' : 'Tags are unavailable because the cluster has no ARN.'}</Box>
        ) : (
          <ClusterReadFailure
            failure={reading.failure}
            connection={connection}
            resource="tags"
            title="Could not load tags."
            onRetry={reading.refresh}
          />
        )
      }
    />
  );
}
