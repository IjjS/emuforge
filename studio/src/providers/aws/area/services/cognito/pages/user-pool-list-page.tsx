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
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { DeleteUserPoolDialog, type PoolToDelete } from '../components/delete-user-pool-dialog';
import { CREATE_USER_POOL_PATH, editUserPoolPath, userPoolPath } from '../paths';
import { useUserPoolListing } from '../pool-queries';
import type { PoolRow } from '../pools-api';

// S1 User pools (issue 134, requirement section 3): the pools a page at a time in the emulator's order, with no
// filter since the API has none. One pool at a time is selected, to open S4 for it or to delete it. A row holds
// neither the pool's MFA nor its deletion protection, so "Edit" opens S4 for any pool and the delete dialog leaves a
// protected pool to the emulator's refusal.

/**
 * The user pool ID column's least width: an id of 24 characters (`ap-southeast-2_AbCdEf123`) on one line, and the
 * cell's padding (about 40px). A minimum is the column's width, the padding included.
 */
const POOL_ID_MIN_WIDTH = 'calc(24ch + 40px)';

export function UserPoolListPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('user pools');
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const [announcement, announce] = useAnnouncer();
  const [selectedId, setSelectedId] = useState<string>();
  const [deleting, setDeleting] = useState<PoolRow>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const deleteButton = useRef<ButtonProps.Ref>(null);
  const restoreDeleteFocus = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const { engineOrigin } = connection;

  const listing = useUserPoolListing(engineOrigin);
  const rows = listing.items ?? [];
  const selected = rows.find((row) => row.id === selectedId);
  const failure = listing.failure && readFailureState(listing.failure, connection, 'user pool list');
  const message = failure?.firstText ?? (listing.pastEnd ? 'No more user pools' : '');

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

  const handleDeleted = (pool: PoolToDelete) => {
    setDeleting(undefined);
    setSelectedId(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            User pool <NameText name={pool.name ?? pool.id} /> deleted.
          </>
        ),
      },
    ]);
    // The delete's own success has the list's reads read again (`useDeleteUserPool`).
  };

  const columns: TableProps.ColumnDefinition<PoolRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: 'clamp(12ch, 30vw, 28ch)',
      cell: (pool) => (
        <Link href={userPoolPath(pool.id)} onFollow={handleFollow}>
          <NameText name={pool.name ?? pool.id} />
        </Link>
      ),
    },
    {
      id: 'id',
      header: 'User pool ID',
      // Wide enough for the longest id (a Region, `_`, nine characters), so at a narrow width the table scrolls
      // rather than breaking the id over several lines.
      minWidth: POOL_ID_MIN_WIDTH,
      cell: (pool) => <ValueText kind="name" value={pool.id} />,
    },
    {
      id: 'created',
      header: 'Created',
      cell: (pool) => <ValueText kind="fixed" value={creationDateText(pool.created)} />,
    },
    {
      id: 'last-modified',
      header: 'Last changed',
      cell: (pool) => <ValueText kind="fixed" value={creationDateText(pool.lastModified)} />,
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
          selectionGroupLabel: 'User pool selection',
          itemSelectionLabel: (_, pool) => `${pool.name ?? pool.id} (${pool.id})`,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.loading}
        loadingText={refreshing ? 'Refreshing user pools' : 'Loading user pools'}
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
                  <Button disabled disabledReason="Select a user pool.">
                    Edit
                  </Button>
                ) : (
                  <Button href={editUserPoolPath(selected.id)} onFollow={handleFollow}>
                    Edit
                  </Button>
                )}
                <Button
                  ref={deleteButton}
                  disabled={selected === undefined || engineOrigin === undefined}
                  {...(selected === undefined ? { disabledReason: 'Select a user pool.' } : {})}
                  onClick={() => setDeleting(selected)}
                >
                  Delete
                </Button>
                <Button variant="primary" href={CREATE_USER_POOL_PATH} onFollow={handleFollow}>
                  Create user pool
                </Button>
              </SpaceBetween>
            }
          >
            User pools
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
                  {listing.pastEnd ? 'No more user pools' : 'No user pools'}
                </Box>
                {!listing.pastEnd && (
                  <Button href={CREATE_USER_POOL_PATH} onFollow={handleFollow}>
                    Create user pool
                  </Button>
                )}
              </SpaceBetween>
            </Box>
          )
        }
      />
      {deleting !== undefined && engineOrigin !== undefined && (
        <DeleteUserPoolDialog
          endpoint={engineOrigin}
          pool={deleting}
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
