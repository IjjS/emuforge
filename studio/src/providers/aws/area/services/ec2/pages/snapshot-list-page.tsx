import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  actionFailureItem,
  ReadFailure,
  readFailureState,
  type ReadFailureState,
} from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, noEndpoint, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { SnapshotDeleteDialog } from '../components/snapshot-delete-dialog';
import { NONE } from '../format';
import { deleteSnapshot, SNAPSHOT_OPERATIONS, type Snapshot } from '../snapshot-api';
import { CREATE_SNAPSHOT_PATH, SNAPSHOTS_WORD } from '../snapshot-format';
import { invalidateSnapshots, useSnapshotListing } from '../snapshot-queries';
import { volumeSizeText } from '../volume-format';

const COLUMNS: TableProps.ColumnDefinition<Snapshot>[] = [
  {
    id: 'snapshot-id',
    header: 'Snapshot ID',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ id }) => <ValueText kind="name" value={id} />,
  },
  {
    id: 'state',
    header: 'State',
    cell: ({ state, progress }) => (
      <>
        <ValueText kind="fixed" value={state} none={NONE} />
        {progress !== undefined && (
          <Box color="text-body-secondary" fontSize="body-s">
            <ValueText kind="fixed" value={progress} />
          </Box>
        )}
      </>
    ),
  },
  {
    id: 'volume-id',
    header: 'Source volume ID',
    minWidth: '24ch',
    cell: ({ volumeId }) => <ValueText kind="name" value={volumeId} none={NONE} />,
  },
  {
    id: 'size',
    header: 'Size',
    cell: ({ size }) => <ValueText kind="fixed" value={volumeSizeText(size)} none={NONE} />,
  },
  {
    id: 'started',
    header: 'Started',
    cell: ({ startedAt }) => <ValueText kind="fixed" value={creationDateText(startedAt)} />,
  },
  {
    id: 'description',
    header: 'Description',
    minWidth: '32ch',
    cell: ({ description }) => <ValueText kind="text" value={description} none={NONE} />,
  },
  {
    id: 'tags',
    header: 'Tags',
    minWidth: '24ch',
    cell: ({ tags }) =>
      tags.length === 0
        ? NONE
        : tags.map(({ key, value }) => (
            <div key={key}>
              <ValueText kind="text" value={value === '' ? key : `${key} = ${value}`} />
            </div>
          )),
  },
];

function listFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'snapshot list');
  // While disconnected, the area's state names the connection instead of the failed read.
  if (failure.kind !== 'other' || state.recovery) return state;
  const first = 'Could not load snapshots.';
  return { ...state, first, firstText: first };
}

function SnapshotListing({
  connection,
  endpoint,
}: Pick<ScreenPageProps, 'connection'> & { endpoint: string | undefined }) {
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const client = useQueryClient();
  const listing = useSnapshotListing(endpoint);
  const [selectedId, setSelectedId] = useState<string>();
  const [deleteFor, setDeleteFor] = useState<string>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef(false);

  const selected = listing.items?.find(({ id }) => id === selectedId);
  const readFailure = listing.failure && listFailure(listing.failure, connection);
  let deleteBlocked: string | undefined;
  if (unavailable) deleteBlocked = 'Not implemented by the emulator.';
  else if (selected === undefined) deleteBlocked = 'Select one snapshot.';

  const handleDelete = async (id: string) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await deleteSnapshot(endpoint ?? noEndpoint(), id, signal);
      if (signal.aborted) return;
      setDeleteFor(undefined);
      setSelectedId(undefined);
      flash.show([{ type: 'success', content: `Deleted snapshot ${id}.` }]);
      invalidateSnapshots(client);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, SNAPSHOT_OPERATIONS.deleteSnapshot);
      const item = actionFailureItem(reason, 'Delete snapshot', endpoint);
      if (reason.kind === 'not-implemented') {
        setUnavailable(true);
        setDeleteFor(undefined);
        flash.show([item]);
      } else {
        setFailure(item);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  };

  return (
    <>
      <Table<Snapshot>
        variant="full-page"
        trackBy="id"
        items={listing.items ?? []}
        columnDefinitions={COLUMNS}
        wrapLines
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedId(detail.selectedItems[0]?.id)}
        ariaLabels={{ selectionGroupLabel: 'Snapshot selection', itemSelectionLabel: (_, { id }) => id }}
        loading={listing.loading}
        loadingText="Loading snapshots…"
        empty={
          readFailure === undefined ? (
            <Box textAlign="center" variant="strong" color="inherit">
              {listing.pastEnd ? 'No more snapshots.' : 'No snapshots found.'}
            </Box>
          ) : (
            <ReadFailure state={readFailure} onRetry={listing.refresh} />
          )
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description="Only your snapshots are shown."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" loading={listing.loading} onClick={listing.refresh} />
                <Button
                  disabled={deleteBlocked !== undefined}
                  {...(deleteBlocked !== undefined && { disabledReason: deleteBlocked })}
                  onClick={() => {
                    setFailure(undefined);
                    setDeleteFor(selected?.id);
                  }}
                >
                  Delete snapshot
                </Button>
                <Button variant="primary" href={CREATE_SNAPSHOT_PATH} onFollow={handleFollow}>
                  Create snapshot
                </Button>
              </SpaceBetween>
            }
          >
            Snapshots
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={listing.loading}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => {
              setSelectedId(undefined);
              listing.goToPage(detail.currentPageIndex);
            }}
          />
        }
      />
      {deleteFor !== undefined && (
        <SnapshotDeleteDialog
          id={deleteFor}
          pending={pending}
          failure={failure}
          onConfirm={() => void handleDelete(deleteFor)}
          onDismiss={() => setDeleteFor(undefined)}
        />
      )}
    </>
  );
}

export function SnapshotListPage({ connection }: ScreenPageProps) {
  useShowsResources(SNAPSHOTS_WORD);
  const down = connection.result !== undefined && connection.result.kind !== 'connected';
  const endpoint = down ? undefined : connection.engineOrigin;
  return <SnapshotListing key={endpoint} connection={connection} endpoint={endpoint} />;
}
