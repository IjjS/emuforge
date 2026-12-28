import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useMemo, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  actionFailureItem,
  readFailureState,
  useAnnouncer,
  type ReadFailureState,
} from '../../../components/failure-states';
import { holdsHiddenWhiteSpace, nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { RdsReadFailure } from '../components/db-snapshot-read-failure';
import { RefusalAlert } from '../components/db-snapshot-refusal';
import { refreshGuidance, useAcceptedOperation } from '../db-snapshot-accepted';
import { unsupportedControl } from '../db-snapshot-unsupported';
import { NONE, parameterGroupHref } from '../format';
import { PARAMETER_GROUP_OPERATIONS, type ParameterGroup, type ParameterGroupKind } from '../parameter-group-api';
import { PARAMETER_GROUP_WORDS } from '../parameter-group-kinds';
import { useParameterGroupActions, useParameterGroupListing } from '../parameter-group-queries';

// The parameter groups of one kind (issue 582), the emulator's defaults included: a page of the kind's list read at a
// time in the API's order. Whether a group may be deleted is the emulator's to say, so "Delete" is offered for each.

interface ListPageProps {
  connection: AreaConnection;
}

function columnsOf(
  nameLabel: string,
  listPath: string,
  onFollow: ReturnType<typeof useFollow>,
): TableProps.ColumnDefinition<ParameterGroup>[] {
  return [
    {
      id: 'name',
      header: nameLabel,
      isRowHeader: true,
      minWidth: '28ch',
      cell: ({ name }) => (
        <Link href={parameterGroupHref(listPath, name)} onFollow={onFollow}>
          <NameText name={name} />
        </Link>
      ),
    },
    {
      id: 'family',
      header: 'Family',
      minWidth: '26ch',
      cell: ({ family }) => <ValueText kind="name" value={family} none={NONE} />,
    },
    {
      id: 'description',
      header: 'Description',
      minWidth: '28ch',
      cell: ({ description }) => <ValueText kind="text" value={description} none={NONE} />,
    },
    {
      id: 'arn',
      header: 'ARN',
      minWidth: '36ch',
      cell: ({ arn }) => <ValueText kind="address" value={arn} none={NONE} />,
    },
  ];
}

function listFailure(failure: RequestFailure, connection: AreaConnection, kind: ParameterGroupKind): ReadFailureState {
  const { one, many } = PARAMETER_GROUP_WORDS[kind];
  const state = readFailureState(failure, connection, `${one} list`);
  const words = `Could not load ${many}.`;
  return failure.kind === 'other' && !state.recovery ? { ...state, first: words, firstText: words } : state;
}

function ParameterGroupsPage({ kind, connection }: ListPageProps & { kind: ParameterGroupKind }) {
  const { one, many, createTitle, createPath, listPath } = PARAMETER_GROUP_WORDS[kind];
  const nameLabel = `${one} name`;
  const operation = PARAMETER_GROUP_OPERATIONS[kind].delete;
  useShowsResources(many);
  const { engineOrigin } = connection;
  const { items, failure, loading, refresh, goToPage, currentPage, openEnd, pagesCount, pastEnd } =
    useParameterGroupListing(kind, engineOrigin);
  const { remove } = useParameterGroupActions(kind, engineOrigin);
  const [accepted, accept] = useAcceptedOperation(items);
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const columns = useMemo(() => columnsOf(nameLabel, listPath, handleFollow), [nameLabel, listPath, handleFollow]);
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const [selectedName, setSelectedName] = useState<string>();
  const [deletingName, setDeletingName] = useState<string>();
  const [refusal, setRefusal] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const inFlight = useRef(false);

  const showPage = (page: number) => {
    if (page !== currentPage) setSelectedName(undefined);
    goToPage(page);
  };

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureState = failure === undefined ? undefined : listFailure(failure, connection, kind);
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
  const selected = rows.find(({ name }) => name === selectedName);
  let deleteReason: string | undefined;
  if (deleteUnavailable) {
    deleteReason = `The emulator does not implement ${operation}.`;
  } else if (selected === undefined) {
    deleteReason = `Select one ${one}.`;
  }

  const handleDelete = async (name: string) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      await remove(name, signal);
      if (signal.aborted) return;
      setDeletingName(undefined);
      setSelectedName(undefined);
      accept(operation);
      flash.show([{ type: 'success', content: `${one} ${nameIdentity(name)} deleted.` }]);
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, operation);
      const item = actionFailureItem(refused, `Delete ${one} ${nameIdentity(name)}`, engineOrigin);
      if (refused.kind === 'not-implemented') {
        setDeleteUnavailable(true);
        setDeletingName(undefined);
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

  const createButton = (variant: 'primary' | 'normal') => (
    <Button variant={variant} href={createPath} onFollow={handleFollow}>
      {createTitle}
    </Button>
  );

  const empty =
    failure !== undefined && failureState !== undefined ? (
      <RdsReadFailure
        failure={failure}
        state={failureState}
        guidance={refreshGuidance(accepted, many)}
        onRetry={refresh}
      />
    ) : (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="s">
          <Box variant="strong" color="inherit">
            {pastEnd ? `No ${many} on this page.` : `No ${many} found.`}
          </Box>
          {!pastEnd && createButton('normal')}
        </SpaceBetween>
      </Box>
    );

  return (
    <>
      <Table<ParameterGroup>
        variant="full-page"
        items={rows}
        trackBy="name"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          setSelectedName(detail.selectedItems[0]?.name);
        }}
        ariaLabels={{
          selectionGroupLabel: `${one} selection`,
          itemSelectionLabel: (_, { name }) => nameIdentity(name),
        }}
        columnDefinitions={columns}
        stickyColumns={{ first: 1 }}
        wrapLines
        loading={loading}
        loadingText={`Loading ${many}`}
        empty={empty}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={items === undefined ? undefined : `(${String(items.length)}${openEnd ? '+' : ''})`}
            description={
              selected !== undefined && (
                <>
                  Selected: <NameText name={selected.name} />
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
                  }}
                />
                <Button
                  ariaHaspopup="dialog"
                  disabled={deleteReason !== undefined}
                  {...(deleteReason === undefined ? {} : { disabledReason: deleteReason })}
                  onClick={() => {
                    if (selected === undefined || deleteReason !== undefined) return;
                    setRefusal(undefined);
                    setDeletingName(selected.name);
                  }}
                >
                  Delete
                </Button>
                {createButton('primary')}
              </SpaceBetween>
            }
          >
            {many}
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
      {deletingName !== undefined && (
        <ConfirmNameDialog
          visible
          header={`Delete ${one}`}
          body={
            <>
              Delete {one} <NameText name={deletingName} />? This cannot be undone.
            </>
          }
          label={`Enter ${nameIdentity(deletingName)} to confirm.`}
          name={deletingName}
          // White space the page cannot show apart is easier to paste than to type.
          nameCopy={
            holdsHiddenWhiteSpace(deletingName) && <CopyValue label={nameLabel} value={deletingName} kind="name" />
          }
          action="Delete"
          pending={pending}
          feedback={refusal !== undefined && <RefusalAlert refusal={refusal} />}
          onConfirm={() => void handleDelete(deletingName)}
          onDismiss={() => {
            setDeletingName(undefined);
          }}
        />
      )}
      {announcement}
    </>
  );
}

/** `/aws/rds/db-parameter-groups`. */
export function DbParameterGroupsPage({ connection }: ListPageProps) {
  return <ParameterGroupsPage kind="db" connection={connection} />;
}

/** `/aws/rds/db-cluster-parameter-groups`. */
export function ClusterParameterGroupsPage({ connection }: ListPageProps) {
  return <ParameterGroupsPage kind="cluster" connection={connection} />;
}
