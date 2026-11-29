import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { ValueText } from '../../../components/value-text';
import { useClientListing } from '../client-queries';
import type { ClientRow } from '../clients-api';
import { DeleteClientDialog, type ClientToDelete } from '../components/delete-client-dialog';
import { PoolGate } from '../components/pool-gate';
import { clientPath, createClientPath, editClientPath, POOL_ID_PARAM } from '../paths';

// S8 User pool clients (issue 134, requirement S8): the pool's clients a page at a time in the emulator's order. One
// client at a time is selected, to open S11 for it or to delete it.

export function ClientListPage({ connection, params }: ScreenPageProps) {
  useShowsResources('user pool clients');
  const poolId = params[POOL_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId}>
      {({ pool }) => <ClientList connection={connection} poolId={pool.id} />}
    </PoolGate>
  );
}

function ClientList({ connection, poolId }: { connection: AreaConnection; poolId: string }) {
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const [announcement, announce] = useAnnouncer();
  const [selectedId, setSelectedId] = useState<string>();
  const [deleting, setDeleting] = useState<ClientRow>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const deleteButton = useRef<ButtonProps.Ref>(null);
  const restoreDeleteFocus = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const { engineOrigin } = connection;

  const listing = useClientListing(engineOrigin, poolId);
  const rows = listing.items ?? [];
  const selected = rows.find((row) => row.id === selectedId);
  const failure = listing.failure && readFailureState(listing.failure, connection, 'user pool client list');
  const message = failure?.firstText ?? (listing.pastEnd ? 'No more user pool clients' : '');

  useEffect(() => {
    announce(message);
  }, [announce, message]);
  useEffect(() => {
    if (deleting !== undefined || !restoreDeleteFocus.current) return;
    restoreDeleteFocus.current = false;
    deleteButton.current?.focus();
  }, [deleting]);
  useEffect(() => {
    if (!listing.loading) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The list's settlement ends explicit refresh feedback.
      setRefreshing(false);
    }
  }, [listing.loading]);

  const refreshList = (explicit = false) => {
    setRefreshing(explicit);
    setSelectedId(undefined);
    listing.refresh();
  };

  const handleDeleted = (client: ClientToDelete) => {
    setDeleting(undefined);
    setSelectedId(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            User pool client <NameText name={client.name ?? client.id} /> deleted.
          </>
        ),
      },
    ]);
    // The delete's own success has the list's reads read again (`useDeleteClient`).
  };

  const columns: TableProps.ColumnDefinition<ClientRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: 'clamp(12ch, 30vw, 28ch)',
      cell: (client) => (
        <Link href={clientPath(poolId, client.id)} onFollow={handleFollow}>
          <NameText name={client.name ?? client.id} />
        </Link>
      ),
    },
    {
      id: 'id',
      header: 'Client ID',
      cell: (client) => <ValueText kind="name" value={client.id} />,
    },
  ];

  return (
    <>
      <Table
        variant="full-page"
        items={rows}
        trackBy="id"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedId(detail.selectedItems[0]?.id)}
        isItemDisabled={() => listing.loading}
        ariaLabels={{
          selectionGroupLabel: 'User pool client selection',
          itemSelectionLabel: (_, client) => `${client.name ?? client.id} (${client.id})`,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.loading}
        loadingText={refreshing ? 'Refreshing user pool clients' : 'Loading user pool clients'}
        header={
          <Header
            variant="awsui-h1-sticky"
            {...(listing.items === undefined ? {} : { counter: `(${String(rows.length)})` })}
            actions={
              <SpaceBetween size="xs" direction="horizontal">
                <Button
                  ariaLabel="Refresh"
                  iconName="refresh"
                  loading={listing.loading}
                  onClick={() => refreshList(true)}
                />
                {selected === undefined ? (
                  <Button disabled disabledReason="Select a user pool client.">
                    Edit
                  </Button>
                ) : (
                  <Button href={editClientPath(poolId, selected.id)} onFollow={handleFollow}>
                    Edit
                  </Button>
                )}
                <Button
                  ref={deleteButton}
                  disabled={selected === undefined || engineOrigin === undefined}
                  {...(selected === undefined ? { disabledReason: 'Select a user pool client.' } : {})}
                  onClick={() => setDeleting(selected)}
                >
                  Delete
                </Button>
                <Button variant="primary" href={createClientPath(poolId)} onFollow={handleFollow}>
                  Create user pool client
                </Button>
              </SpaceBetween>
            }
          >
            User pool clients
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
        empty={
          failure ? (
            <ReadFailure state={failure} onRetry={() => refreshList()} />
          ) : (
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="s">
                <Box variant="strong" color="inherit">
                  {listing.pastEnd ? 'No more user pool clients' : 'No user pool clients'}
                </Box>
                {!listing.pastEnd && (
                  <Button href={createClientPath(poolId)} onFollow={handleFollow}>
                    Create user pool client
                  </Button>
                )}
              </SpaceBetween>
            </Box>
          )
        }
      />
      {deleting !== undefined && engineOrigin !== undefined && (
        <DeleteClientDialog
          endpoint={engineOrigin}
          poolId={poolId}
          client={deleting}
          unavailable={deleteUnavailable}
          onUnavailable={() => setDeleteUnavailable(true)}
          onDeleted={handleDeleted}
          onDismiss={() => {
            restoreDeleteFocus.current = true;
            setDeleting(undefined);
          }}
        />
      )}
      {announcement}
    </>
  );
}
