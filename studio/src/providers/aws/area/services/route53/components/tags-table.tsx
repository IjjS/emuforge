import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { ValueText } from '../../../components/value-text';
import type { ZoneTag } from '../tags-api';
import { ZoneReadFailure } from './zone-details';

const columns: TableProps.ColumnDefinition<ZoneTag>[] = [
  {
    id: 'key',
    header: 'Key',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ key }) => <ValueText kind="name" value={key} />,
  },
  { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} /> },
];

export function TagsTable({
  items,
  loading,
  failure,
  connection,
  onRetry,
  actions,
}: {
  items: readonly ZoneTag[] | undefined;
  loading: boolean;
  failure: RequestFailure | undefined;
  connection: AreaConnection;
  onRetry: () => void;
  actions: ReactNode;
}) {
  return (
    <Table<ZoneTag>
      items={items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={loading}
      loadingText="Loading tags"
      empty={
        failure !== undefined ? (
          <ZoneReadFailure failure={failure} connection={connection} resource="tags" onRetry={onRetry} />
        ) : (
          <Box textAlign="center" color="inherit">
            <Box variant="strong" color="inherit">
              No tags
            </Box>
            <Box color="inherit">This hosted zone has no tags.</Box>
          </Box>
        )
      }
      header={
        <Header variant="h2" actions={actions}>
          Tags
        </Header>
      }
    />
  );
}
