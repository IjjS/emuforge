import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteUserDialog } from '../components/delete-user-dialog';
import { PoolGate } from '../components/pool-gate';
import { UserFilterBar } from '../components/user-filter';
import { createUserPath, POOL_ID_PARAM, userPath } from '../paths';
import type { UserPool } from '../pool-api';
import { activeFilter, type UserFilter } from '../user-filter';
import { enabledIndicatorType, enabledText, statusIndicatorType, statusText } from '../user-format';
import { useUserListing } from '../user-queries';
import type { UserRow } from '../users-api';

// S5 Users (issue 134, requirement S5): a pool's users a page at a time in the emulator's order, one filter sent to the
// emulator as `Filter`, and the selected user deleted from here.

/**
 * The minimum widths that keep six columns inside the table at 1280 beside the open navigation without a value broken
 * inside a word: Email holds a common address ("alice@example.com") on one line, Username a UUID broken only at its
 * hyphens, Status wraps at its spaces ("Force change" over "password"), Enabled holds "Disabled", and a date wraps
 * at its spaces, at most three lines ("November 30," over "2026, 00:05:34" over "(UTC+09:00)").
 */
const USERNAME_MIN_WIDTH = 'calc(15ch + 32px)';
const EMAIL_MIN_WIDTH = 'calc(17ch + 40px)';
const STATUS_MIN_WIDTH = 'calc(12ch + 54px)';
const ENABLED_MIN_WIDTH = 'calc(8ch + 56px)';
const DATE_MIN_WIDTH = 'calc(14ch + 44px)';

export function UserListPage({ connection, params }: ScreenPageProps) {
  useShowsResources('users');
  const poolId = params[POOL_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId} heading="Users">
      {({ pool }) => <UserList connection={connection} pool={pool} />}
    </PoolGate>
  );
}

function UserList({ connection, pool }: { connection: AreaConnection; pool: UserPool }) {
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const [announcement, announce] = useAnnouncer();
  const [filter, setFilter] = useState<UserFilter>();
  const [selectedName, setSelectedName] = useState<string>();
  const [deleting, setDeleting] = useState<UserRow>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const deleteButton = useRef<ButtonProps.Ref>(null);
  const restoreDeleteFocus = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const { engineOrigin } = connection;

  const listing = useUserListing(engineOrigin, pool.id, filter);
  const rows = listing.items ?? [];
  const selected = rows.find((row) => row.username === selectedName);
  const failure = listing.failure && readFailureState(listing.failure, connection, 'user list');
  const message = failure?.firstText ?? (listing.pastEnd ? 'No more users' : '');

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
    setSelectedName(undefined);
    listing.refresh();
  };

  const handleDeleted = (username: string) => {
    setDeleting(undefined);
    setSelectedName(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            User <ValueText kind="name" value={username} /> deleted.
          </>
        ),
      },
    ]);
    // The delete's own success has the pool's user lists read again (`useDeleteUser`).
  };

  const columns: TableProps.ColumnDefinition<UserRow>[] = [
    {
      id: 'username',
      header: 'Username',
      isRowHeader: true,
      minWidth: USERNAME_MIN_WIDTH,
      cell: (user) => (
        <Link href={userPath(pool.id, user.username)} onFollow={handleFollow}>
          <ValueText kind="name" value={user.username} />
        </Link>
      ),
    },
    {
      id: 'email',
      header: 'Email',
      minWidth: EMAIL_MIN_WIDTH,
      cell: (user) => <ValueText kind="name" value={user.email} none="-" />,
    },
    {
      id: 'status',
      header: 'Status',
      minWidth: STATUS_MIN_WIDTH,
      cell: (user) => {
        const type = statusIndicatorType(user.status);
        return type ? (
          <StatusIndicator type={type}>
            <ValueText kind="fixed" value={statusText(user.status)} />
          </StatusIndicator>
        ) : (
          <ValueText kind="fixed" value={statusText(user.status)} />
        );
      },
    },
    {
      id: 'enabled',
      header: 'Enabled',
      minWidth: ENABLED_MIN_WIDTH,
      cell: (user) => {
        const type = enabledIndicatorType(user.enabled);
        return type ? (
          <StatusIndicator type={type}>
            <ValueText kind="fixed" value={enabledText(user.enabled)} />
          </StatusIndicator>
        ) : (
          <ValueText kind="fixed" value={enabledText(user.enabled)} />
        );
      },
    },
    {
      id: 'created',
      header: 'Created',
      minWidth: DATE_MIN_WIDTH,
      cell: (user) => <ValueText kind="fixed" value={creationDateText(user.created)} />,
    },
    {
      id: 'last-modified',
      header: 'Last changed',
      minWidth: DATE_MIN_WIDTH,
      cell: (user) => <ValueText kind="fixed" value={creationDateText(user.lastModified)} />,
    },
  ];

  return (
    <>
      <Table
        variant="full-page"
        items={rows}
        trackBy="username"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedName(detail.selectedItems[0]?.username)}
        isItemDisabled={() => listing.loading}
        ariaLabels={{
          selectionGroupLabel: 'User selection',
          itemSelectionLabel: (_, user) => user.username,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.loading}
        loadingText={refreshing ? 'Refreshing users' : 'Loading users'}
        filter={
          <UserFilterBar
            disabled={engineOrigin === undefined}
            onSearch={(next) => {
              setSelectedName(undefined);
              setFilter(activeFilter(next));
            }}
            onClear={() => {
              setSelectedName(undefined);
              setFilter(undefined);
            }}
          />
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description={
              <>
                User pool <NameText name={pool.name ?? pool.id} />
              </>
            }
            {...(listing.items === undefined ? {} : { counter: `(${String(rows.length)})` })}
            actions={
              <SpaceBetween size="xs" direction="horizontal">
                <Button
                  ariaLabel="Refresh"
                  iconName="refresh"
                  loading={listing.loading}
                  onClick={() => refreshList(true)}
                />
                <Button
                  ref={deleteButton}
                  disabled={selected === undefined || engineOrigin === undefined}
                  {...(selected === undefined ? { disabledReason: 'Select a user.' } : {})}
                  onClick={() => setDeleting(selected)}
                >
                  Delete
                </Button>
                <Button variant="primary" href={createUserPath(pool.id)} onFollow={handleFollow}>
                  Create user
                </Button>
              </SpaceBetween>
            }
          >
            Users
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
              setSelectedName(undefined);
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
                  {listing.pastEnd ? 'No more users' : filter === undefined ? 'No users' : 'No users match'}
                </Box>
                {!listing.pastEnd && filter === undefined && (
                  <Button href={createUserPath(pool.id)} onFollow={handleFollow}>
                    Create user
                  </Button>
                )}
              </SpaceBetween>
            </Box>
          )
        }
      />
      {deleting !== undefined && engineOrigin !== undefined && (
        <DeleteUserDialog
          endpoint={engineOrigin}
          poolId={pool.id}
          username={deleting.username}
          email={deleting.email}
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
