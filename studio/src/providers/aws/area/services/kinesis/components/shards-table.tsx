import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import type { AreaConnection } from '../../../components/emulator-line';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { StreamShard } from '../stream-api';
import { hashKeyRange, shardStatusText } from '../stream-format';
import { StreamReadFailure } from './stream-details';

const columns: TableProps.ColumnDefinition<StreamShard>[] = [
  {
    id: 'shard',
    header: 'Shard ID',
    isRowHeader: true,
    minWidth: '28ch',
    cell: ({ id }) => <ValueText kind="name" value={id} />,
  },
  { id: 'status', header: 'Status', cell: ({ closed }) => shardStatusText(closed) },
  {
    id: 'hashKeyRange',
    header: 'Hash key range',
    cell: ({ startHashKey, endHashKey }) => {
      const [start, end] = hashKeyRange(startHashKey, endHashKey);
      return (
        <>
          <ValueText kind="fixed" value={start} /> to <ValueText kind="fixed" value={end} />
        </>
      );
    },
  },
  {
    id: 'parent',
    header: 'Parent shard',
    minWidth: '28ch',
    cell: ({ parentId }) => <ValueText kind="name" value={parentId} none="-" />,
  },
];

export function ShardsTable({
  connection,
  ready,
  listing,
}: {
  connection: AreaConnection;
  ready: boolean;
  listing: TokenListing<StreamShard>;
}) {
  let empty;
  if (!ready) {
    empty = <Box textAlign="center">Shards are shown once the stream is active.</Box>;
  } else if (listing.failure !== undefined) {
    empty = (
      <StreamReadFailure
        failure={listing.failure}
        connection={connection}
        resource="shards"
        onRetry={listing.refresh}
      />
    );
  } else {
    empty = <Box textAlign="center">No shards</Box>;
  }

  return (
    <Table
      header={<Header variant="h2">Shards</Header>}
      items={ready ? (listing.items ?? []) : []}
      trackBy="id"
      columnDefinitions={columns}
      wrapLines
      loading={ready && listing.loading}
      loadingText="Loading shards"
      empty={empty}
      pagination={
        ready && (
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${page}`,
            }}
          />
        )
      }
    />
  );
}
