import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { ValueText } from '../../../components/value-text';
import { isMissingPutResult, type PutBatchEntry } from '../records-api';

const COLUMNS: TableProps.ColumnDefinition<PutBatchEntry>[] = [
  {
    id: 'record',
    header: 'Record',
    isRowHeader: true,
    cell: (entry) => (
      <>
        <ValueText kind="fixed" value={String(entry.record)} />
        {isMissingPutResult(entry) && <Box color="text-status-warning">No result returned</Box>}
      </>
    ),
  },
  {
    id: 'shard',
    header: 'Shard ID',
    minWidth: '24ch',
    cell: ({ shardId }) => <ValueText kind="name" value={shardId} none="-" />,
  },
  {
    id: 'sequence',
    header: 'Sequence number',
    minWidth: '24ch',
    cell: ({ sequenceNumber }) => <ValueText kind="name" value={sequenceNumber} none="-" />,
  },
  {
    id: 'error',
    header: 'Error',
    cell: ({ errorCode, errorMessage }) => (
      <ValueText kind="text" value={[errorCode, errorMessage].filter(Boolean).join(': ')} none="-" />
    ),
  },
];

export function PutResults({ entries }: { entries: PutBatchEntry[] }) {
  return (
    <Table
      variant="embedded"
      ariaLabels={{ tableLabel: 'Put results' }}
      header={<Header variant="h3">Put results</Header>}
      columnDefinitions={COLUMNS}
      items={entries}
      trackBy="record"
      wrapLines
    />
  );
}
