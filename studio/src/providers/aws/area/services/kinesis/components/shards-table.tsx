import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState } from '../../../components/failure-states';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { RESHARD_OPERATIONS, type ReshardAction } from '../reshard-api';
import { RESHARD_LABELS, reshardUnavailableReason } from '../shard-choices';
import type { StreamShard } from '../stream-api';
import { hashKeyRange, shardStatusText } from '../stream-format';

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
    cell: ({ parentId, adjacentParentId }) => {
      const parents = [parentId, adjacentParentId].filter((id) => id !== undefined);
      return <ValueText kind="name" value={parents.length === 0 ? undefined : parents.join(', ')} none="-" />;
    },
  },
];

export function ShardsTable({
  connection,
  ready,
  listing,
  status,
  mode,
  unavailable,
  onOpen,
}: {
  connection: AreaConnection;
  ready: boolean;
  listing: TokenListing<StreamShard>;
  status: string | undefined;
  mode: string | undefined;
  unavailable: Partial<Record<ReshardAction, boolean>>;
  onOpen: (action: ReshardAction) => void;
}) {
  let empty;
  if (!ready) {
    empty = <Box textAlign="center">Shards are shown once the stream is active.</Box>;
  } else if (listing.failure !== undefined) {
    empty = (
      <div role="alert">
        <ReadFailure state={readFailureState(listing.failure, connection, 'shards')} onRetry={listing.refresh} />
      </div>
    );
  } else {
    empty = <Box textAlign="center">No shards</Box>;
  }

  const reason = reshardUnavailableReason(status, mode);
  return (
    <Table
      header={
        <Header
          variant="h2"
          {...(reason === undefined ? {} : { description: reason })}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {(['split', 'merge'] as const).map((action) => {
                const why = unavailable[action]
                  ? `Not implemented by the emulator (${RESHARD_OPERATIONS[action]}).`
                  : reason;
                return (
                  <Button
                    key={action}
                    disabled={why !== undefined}
                    {...(why === undefined ? {} : { disabledReason: why })}
                    onClick={() => onOpen(action)}
                  >
                    {RESHARD_LABELS[action]}
                  </Button>
                );
              })}
            </SpaceBetween>
          }
        >
          Shards
        </Header>
      }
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
