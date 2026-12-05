import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import type { Tag } from '../../../components/tags';
import { ValueText } from '../../../components/value-text';
import { hasEmptyTagKey } from '../stream-format';
import type { StreamTagsState } from '../stream-queries';
import { StreamReadFailure } from './stream-details';

const columns: TableProps.ColumnDefinition<Tag>[] = [
  {
    id: 'key',
    header: 'Key',
    isRowHeader: true,
    minWidth: '28ch',
    cell: (tag) =>
      hasEmptyTagKey(tag) ? (
        'This tag has an empty key, which the emulator cannot be asked to remove.'
      ) : (
        <ValueText kind="name" value={tag.key} />
      ),
  },
  { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} /> },
];

export function TagsTable({
  connection,
  state,
  onRetry,
  headerActions,
}: {
  connection: AreaConnection;
  state: StreamTagsState;
  onRetry: () => void;
  headerActions?: ReactNode;
}) {
  return (
    <Table
      header={
        <Header variant="h2" actions={headerActions}>
          Tags
        </Header>
      }
      items={state.kind === 'ready' ? state.tags : []}
      trackBy="key"
      columnDefinitions={columns}
      wrapLines
      loading={state.kind === 'loading'}
      loadingText="Loading tags"
      empty={
        state.kind === 'failed' ? (
          <StreamReadFailure failure={state.failure} connection={connection} resource="tags" onRetry={onRetry} />
        ) : (
          <Box textAlign="center">No tags</Box>
        )
      }
    />
  );
}
