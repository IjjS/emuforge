import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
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
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { RdsReadFailure } from '../components/db-snapshot-read-failure';
import { RefusalAlert } from '../components/db-snapshot-refusal';
import { SnapshotTagsRegion, type ResourceTagsRef } from '../components/resource-tags';
import { StatusValue } from '../components/status';
import { refreshGuidance, useAcceptedOperation } from '../db-snapshot-accepted';
import { DB_SNAPSHOT_OPERATIONS, type DbSnapshot } from '../db-snapshot-api';
import { useDbSnapshotActions, useDbSnapshotListing } from '../db-snapshot-queries';
import { unsupportedControl } from '../db-snapshot-unsupported';
import { DB_SNAPSHOTS_TITLE, engineText, INSTANCES_PATH, NONE, restoreDbSnapshotHref } from '../format';
import { useSnapshotTags } from '../resource-tag-target';

// The DB snapshots of DB instances (issue 579): every type in one list, whoever made them, a page of
// `DescribeDBSnapshots` at a time in the API's order. A source may no longer exist, so it is a name and not a link.

const LOAD_FAILED = `Could not load ${DB_SNAPSHOTS_TITLE}.`;

// With the compact table, these floors fit all seven columns at 1280 beside the side navigation: a name of 24 characters
// stays on one line and the creation date takes two.
const columns: TableProps.ColumnDefinition<DbSnapshot>[] = [
  {
    id: 'id',
    header: 'DB snapshot name',
    isRowHeader: true,
    minWidth: '25ch',
    cell: ({ id }) => <ValueText kind="name" value={id} />,
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ status }) => <StatusValue status={status} />,
  },
  {
    id: 'progress',
    header: 'Progress',
    cell: ({ progress }) => (
      <ValueText kind="fixed" value={progress === undefined ? undefined : `${String(progress)}%`} none={NONE} />
    ),
  },
  {
    id: 'type',
    header: 'Type',
    cell: ({ type }) => <ValueText kind="fixed" value={type} none={NONE} />,
  },
  {
    id: 'source',
    header: 'Source DB instance',
    minWidth: '16ch',
    cell: ({ sourceId }) => <ValueText kind="name" value={sourceId} none={NONE} />,
  },
  {
    id: 'engine',
    header: 'Engine',
    cell: ({ engine, engineVersion }) => (
      <ValueText kind="fixed" value={engineText(engine, engineVersion)} none={NONE} />
    ),
  },
  {
    id: 'created',
    header: 'Created',
    minWidth: '22ch',
    cell: ({ createdAt }) => <ValueText kind="fixed" value={creationDateText(createdAt)} />,
  },
];

function listFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'DB snapshot list');
  return failure.kind === 'other' && !state.recovery ? { ...state, first: LOAD_FAILED, firstText: LOAD_FAILED } : state;
}

export function DbSnapshotsPage({ connection }: { connection: AreaConnection }) {
  useShowsResources(DB_SNAPSHOTS_TITLE);
  const { engineOrigin } = connection;
  const { items, failure, loading, refresh, goToPage, currentPage, openEnd, pagesCount, pastEnd } =
    useDbSnapshotListing(engineOrigin);
  const { remove } = useDbSnapshotActions(engineOrigin);
  const [accepted, accept] = useAcceptedOperation(items);
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const [selectedId, setSelectedId] = useState<string>();
  const [deletingId, setDeletingId] = useState<string>();
  const [refusal, setRefusal] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const inFlight = useRef(false);
  const tags = useSnapshotTags('db-snapshot', items);
  const tagsRef = useRef<ResourceTagsRef>(null);

  const showPage = (page: number) => {
    if (page !== currentPage) {
      setSelectedId(undefined);
      tags.close();
    }
    goToPage(page);
  };

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureState = failure === undefined ? undefined : listFailure(failure, connection);
  const failureLine = failureState?.firstText;
  const [seenFailure, setSeenFailure] = useState<string>();
  if (seenFailure !== failureLine) {
    setSeenFailure(failureLine);
    if (failureLine !== undefined) announce(failureLine);
  }
  const connectionKind = connection.result?.kind;
  const [seenConnection, setSeenConnection] = useState(connectionKind);
  if (seenConnection !== connectionKind) {
    setSeenConnection(connectionKind);
    if (connectionKind === 'connected' && (seenConnection !== undefined || failure !== undefined)) {
      // A restarted emulator may no longer accept the markers of its previous list.
      showPage(1);
    }
  }

  const rows = items ?? [];
  const selected = rows.find(({ id }) => id === selectedId);
  const selectReason = selected === undefined ? 'Select one DB snapshot.' : undefined;
  const deleteReason = deleteUnavailable
    ? `The emulator does not implement ${DB_SNAPSHOT_OPERATIONS.delete}.`
    : selectReason;

  const handleDelete = async (id: string) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      await remove(id, signal);
      if (signal.aborted) return;
      setDeletingId(undefined);
      setSelectedId(undefined);
      tags.close();
      accept(DB_SNAPSHOT_OPERATIONS.delete);
      flash.show([{ type: 'success', content: `DB snapshot ${id} deleted.` }]);
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, DB_SNAPSHOT_OPERATIONS.delete);
      const item = actionFailureItem(refused, `Delete DB snapshot ${id}`, engineOrigin);
      if (refused.kind === 'not-implemented') {
        setDeleteUnavailable(true);
        setDeletingId(undefined);
        flash.show([item]);
      } else {
        setRefusal(item);
      }
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  };

  const empty =
    failure !== undefined && failureState !== undefined ? (
      <RdsReadFailure
        failure={failure}
        state={failureState}
        guidance={refreshGuidance(accepted, DB_SNAPSHOTS_TITLE)}
        onRetry={refresh}
      />
    ) : (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            {pastEnd ? 'No DB snapshots on this page.' : 'No DB snapshots found.'}
          </Box>
          {!pastEnd && (
            <Box variant="p" color="inherit">
              In{' '}
              <Link href={INSTANCES_PATH} onFollow={handleFollow}>
                DB instances
              </Link>
              , open a DB instance and choose Take DB snapshot.
            </Box>
          )}
        </SpaceBetween>
      </Box>
    );

  return (
    <>
      <Table<DbSnapshot>
        variant="full-page"
        items={rows}
        trackBy="id"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          setSelectedId(detail.selectedItems[0]?.id);
          tags.follow(detail.selectedItems[0]?.id);
        }}
        ariaLabels={{
          selectionGroupLabel: 'DB snapshot selection',
          itemSelectionLabel: (_, { id }) => id,
        }}
        columnDefinitions={columns}
        stickyColumns={{ first: 1 }}
        contentDensity="compact"
        wrapLines
        loading={loading}
        loadingText={`Loading ${DB_SNAPSHOTS_TITLE}`}
        empty={empty}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={items === undefined ? undefined : `(${String(items.length)}${openEnd ? '+' : ''})`}
            description={
              selected !== undefined && (
                <>
                  Selected: <ValueText kind="name" value={selected.id} />
                </>
              )
            }
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  loading={loading}
                  {...unsupportedControl(failure)}
                  onClick={() => {
                    showPage(1);
                    tagsRef.current?.refresh();
                  }}
                />
                <Button
                  disabled={selectReason !== undefined}
                  {...(selectReason === undefined ? {} : { disabledReason: selectReason })}
                  onClick={() => {
                    if (selected !== undefined) tags.open(selected.id);
                  }}
                >
                  Tags
                </Button>
                <Button
                  disabled={selectReason !== undefined}
                  {...(selectReason === undefined ? {} : { disabledReason: selectReason })}
                  {...(selected === undefined ? {} : { href: restoreDbSnapshotHref(selected.id) })}
                  onFollow={handleFollow}
                >
                  Restore
                </Button>
                <Button
                  ariaHaspopup="dialog"
                  disabled={deleteReason !== undefined}
                  {...(deleteReason === undefined ? {} : { disabledReason: deleteReason })}
                  onClick={() => {
                    if (selected === undefined || deleteReason !== undefined) return;
                    setRefusal(undefined);
                    setDeletingId(selected.id);
                  }}
                >
                  Delete
                </Button>
              </SpaceBetween>
            }
          >
            {DB_SNAPSHOTS_TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={currentPage}
            pagesCount={pagesCount}
            openEnd={openEnd}
            disabled={loading || failure?.kind === 'not-implemented'}
            ariaLabels={{
              nextPageLabel: 'Next',
              previousPageLabel: 'Previous',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => {
              showPage(detail.currentPageIndex);
            }}
          />
        }
      />
      <SnapshotTagsRegion ref={tagsRef} tags={tags} connection={connection} />
      {deletingId !== undefined && (
        <ConfirmNameDialog
          visible
          header="Delete DB snapshot"
          body={
            <>
              Delete DB snapshot <ValueText kind="name" value={deletingId} />? This cannot be undone.
            </>
          }
          label={`Enter ${deletingId} to confirm.`}
          name={deletingId}
          action="Delete"
          pending={pending}
          feedback={refusal !== undefined && <RefusalAlert refusal={refusal} />}
          onConfirm={() => void handleDelete(deletingId)}
          onDismiss={() => {
            setDeletingId(undefined);
          }}
        />
      )}
      {announcement}
    </>
  );
}
