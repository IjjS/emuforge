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
  readFailureState,
  useAnnouncer,
  type ReadFailureState,
} from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, noEndpoint, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadButton, Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead } from '../components/ec2-read-unavailable';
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

/**
 * `/aws/ec2/snapshots`. A failed read, or a list shown while the connection was not connected, is read again by itself
 * once the connection is connected again. A read answered with 501 is asked for again only after a lost connection.
 */
export function SnapshotListPage({ connection }: ScreenPageProps) {
  useShowsResources(SNAPSHOTS_WORD);
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const client = useQueryClient();
  const [announcement, announce] = useAnnouncer();
  const { engineOrigin } = connection;
  const listing = useSnapshotListing(engineOrigin);
  const { refresh } = listing;
  const [selectedId, setSelectedId] = useState<string>();
  // The snapshot as it was when its dialog opened: a read behind the dialog does not change it.
  const [deleting, setDeleting] = useState<Snapshot>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef(false);

  const selected = listing.items?.find(({ id }) => id === selectedId);
  const readFailure = listing.failure && {
    failure: listing.failure,
    state: listFailure(listing.failure, connection),
  };
  const unreadable = unavailableRead(listing.failure) !== undefined;

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureLine = readFailure?.state.firstText;
  const [seenFailureLine, setSeenFailureLine] = useState<string>();
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  const down = connection.result !== undefined && !connected;
  const [wasDown, setWasDown] = useState(down);
  if (down && !wasDown) {
    setWasDown(true);
  }
  if (failureLine !== seenFailureLine) {
    setSeenFailureLine(failureLine);
    if (failureLine !== undefined) announce(failureLine);
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && ((listing.failure !== undefined && !unreadable) || wasDown)) {
      setWasDown(false);
      refresh();
    }
  }

  let deleteBlocked: string | undefined;
  if (unavailable) deleteBlocked = 'Not implemented by the emulator.';
  else if (selected === undefined) deleteBlocked = 'Select one snapshot.';

  const handleDelete = async ({ id }: Snapshot) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await deleteSnapshot(engineOrigin ?? noEndpoint(), id, signal);
      if (signal.aborted) return;
      setDeleting(undefined);
      setSelectedId(undefined);
      flash.show([{ type: 'success', content: `Deleted snapshot ${id}.` }]);
      invalidateSnapshots(client);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, SNAPSHOT_OPERATIONS.deleteSnapshot);
      const item = actionFailureItem(reason, 'Delete snapshot', engineOrigin);
      if (reason.kind === 'not-implemented') {
        setUnavailable(true);
        setDeleting(undefined);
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
            <Ec2ReadFailure {...readFailure} onRetry={refresh} />
          )
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description="Only your snapshots are shown."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Ec2ReadButton
                  iconName="refresh"
                  ariaLabel="Refresh"
                  loading={listing.loading}
                  failure={listing.failure}
                  onRead={refresh}
                />
                <Button
                  disabled={deleteBlocked !== undefined}
                  {...(deleteBlocked !== undefined && { disabledReason: deleteBlocked })}
                  onClick={() => {
                    setFailure(undefined);
                    setDeleting(selected);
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
            disabled={listing.loading || unreadable}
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
      {deleting !== undefined && (
        <SnapshotDeleteDialog
          snapshot={deleting}
          pending={pending}
          failure={failure}
          onConfirm={() => void handleDelete(deleting)}
          onDismiss={() => setDeleting(undefined)}
        />
      )}
      {announcement}
    </>
  );
}
