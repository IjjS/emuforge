import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { DeleteStreamDialog } from '../components/delete-stream-dialog';
import { isActive, isInBetween, modeText, statusText } from '../format';
import { CREATE_STREAM_PATH, streamPath } from '../paths';
import { useStreamListing } from '../queries';
import type { StreamRow } from '../streams-api';

export function StreamsPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('streams');
  const follow = useFollow();
  const flash = usePageFlash();
  const listing = useStreamListing(connection.engineOrigin);
  const [selectedName, setSelectedName] = useState<string>();
  const [deleteName, setDeleteName] = useState<string>();
  const selected = listing.items?.find(({ name }) => name === selectedName);
  const failure =
    listing.failure === undefined ? undefined : readFailureState(listing.failure, connection, 'stream list');

  function handleRefresh() {
    setSelectedName(undefined);
    listing.refresh();
  }

  function handleDeleted(name: string) {
    setDeleteName(undefined);
    flash.show([{ type: 'success', content: `Stream ${name} is being deleted.` }]);
    handleRefresh();
  }

  const columns: TableProps.ColumnDefinition<StreamRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '28ch',
      cell: ({ name }) => (
        <Link href={streamPath(name)} onFollow={follow}>
          <ValueText kind="name" value={name} />
        </Link>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      minWidth: 128,
      cell: ({ status }) =>
        isActive(status) || isInBetween(status) ? (
          <StatusIndicator type={isActive(status) ? 'success' : 'in-progress'}>
            <ValueText kind="fixed" value={statusText(status)} />
          </StatusIndicator>
        ) : (
          <ValueText kind="fixed" value={statusText(status)} />
        ),
    },
    {
      id: 'mode',
      header: 'Capacity mode',
      cell: ({ mode }) => <ValueText kind="fixed" value={modeText(mode)} />,
    },
    {
      id: 'created',
      header: 'Created',
      cell: ({ createdAt }) => <ValueText kind="fixed" value={creationDateText(createdAt)} />,
    },
  ];

  return (
    <>
      <Table<StreamRow>
        variant="full-page"
        items={listing.items ?? []}
        trackBy="name"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedName(detail.selectedItems[0]?.name)}
        ariaLabels={{ selectionGroupLabel: 'Stream selection', itemSelectionLabel: (_, { name }) => `Select ${name}` }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.loading}
        loadingText="Loading streams"
        empty={
          <Box color="inherit" textAlign="center">
            {failure === undefined ? (
              <SpaceBetween size="s">
                <Box variant="strong" color="inherit">
                  {listing.pastEnd ? 'No more streams' : 'No streams'}
                </Box>
                {!listing.pastEnd && (
                  <Button href={CREATE_STREAM_PATH} onFollow={follow}>
                    Create stream
                  </Button>
                )}
              </SpaceBetween>
            ) : (
              <SpaceBetween size="s">
                <div role="alert">
                  <StatusIndicator type={failure.type}>{failure.first}</StatusIndicator>
                  {failure.detail !== undefined && (
                    <Box variant="p" color="inherit">
                      {failure.detail}
                    </Box>
                  )}
                </div>
                {failure.recovery && (
                  <Link href="/" onFollow={follow}>
                    Connection status
                  </Link>
                )}
                <Button onClick={handleRefresh}>Try again</Button>
              </SpaceBetween>
            )}
          </Box>
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={listing.items === undefined ? undefined : `(${String(listing.items.length)})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={handleRefresh} />
                <Button disabled={selected === undefined} onClick={() => setDeleteName(selected?.name)}>
                  Delete
                </Button>
                <Button variant="primary" href={CREATE_STREAM_PATH} onFollow={follow}>
                  Create stream
                </Button>
              </SpaceBetween>
            }
          >
            Streams
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            onChange={({ detail }) => {
              setSelectedName(undefined);
              listing.goToPage(detail.currentPageIndex);
            }}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
          />
        }
      />
      {deleteName !== undefined && (
        <DeleteStreamDialog
          name={deleteName}
          connection={connection}
          onDeleted={handleDeleted}
          onDismiss={() => setDeleteName(undefined)}
        />
      )}
    </>
  );
}
