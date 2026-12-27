import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useRef, useState } from 'react';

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
import { StatusValue } from '../components/status';
import { refreshGuidance, useAcceptedOperation } from '../db-snapshot-accepted';
import { unsupportedControl } from '../db-snapshot-unsupported';
import { CREATE_SUBNET_GROUP_PATH, CREATE_SUBNET_GROUP_TITLE, NONE, SUBNET_GROUPS_TITLE } from '../format';
import { SUBNET_GROUP_OPERATIONS, zonesOf, type SubnetGroup } from '../subnet-group-api';
import { SUBNET_GROUP_NAME_LABEL } from '../subnet-group-form';
import { useSubnetGroupActions, useSubnetGroupListing } from '../subnet-group-queries';

// The DB subnet groups (issue 581), the emulator's own `default` included: a page of `DescribeDBSubnetGroups` at a time
// in the API's order. Whether a group may be deleted is the emulator's to say, so "Delete" is offered for each.

const LOAD_FAILED = `Could not load ${SUBNET_GROUPS_TITLE}.`;

const counted = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? '' : 's'}`;

/** How many subnets the group has in how many zones, opened in place to each subnet with its zone. */
function Subnets({ group: { name, subnets } }: { group: SubnetGroup }) {
  if (subnets.length === 0) return <>{NONE}</>;
  const summary = `${counted(subnets.length, 'subnet')} in ${counted(zonesOf(subnets).length, 'zone')}`;
  return (
    <ExpandableSection variant="inline" headerText={summary} headerAriaLabel={`${summary}, ${nameIdentity(name)}`}>
      <SpaceBetween size="xs">
        {subnets.map(({ id, zone }, index) => (
          // A group may hold one subnet twice, and the rows of one answer never move.
          <div key={index}>
            <ValueText kind="name" value={id} />{' '}
            <Box variant="span" color="text-body-secondary">
              <ValueText kind="fixed" value={zone} none={NONE} />
            </Box>
          </div>
        ))}
      </SpaceBetween>
    </ExpandableSection>
  );
}

const columns: TableProps.ColumnDefinition<SubnetGroup>[] = [
  {
    id: 'name',
    header: SUBNET_GROUP_NAME_LABEL,
    isRowHeader: true,
    minWidth: '28ch',
    cell: ({ name }) => <NameText name={name} />,
  },
  {
    id: 'status',
    header: 'Status',
    minWidth: '14ch',
    cell: ({ status }) => <StatusValue status={status} />,
  },
  {
    id: 'vpc',
    header: 'VPC',
    minWidth: '28ch',
    cell: ({ vpcId }) => <ValueText kind="name" value={vpcId} none={NONE} />,
  },
  {
    id: 'subnets',
    header: 'Subnets',
    minWidth: '30ch',
    cell: (group) => <Subnets group={group} />,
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

function listFailure(failure: RequestFailure, connection: AreaConnection): ReadFailureState {
  const state = readFailureState(failure, connection, 'DB subnet group list');
  return failure.kind === 'other' && !state.recovery ? { ...state, first: LOAD_FAILED, firstText: LOAD_FAILED } : state;
}

export function SubnetGroupsPage({ connection }: { connection: AreaConnection }) {
  useShowsResources(SUBNET_GROUPS_TITLE);
  const { engineOrigin } = connection;
  const { items, failure, loading, refresh, goToPage, currentPage, openEnd, pagesCount, pastEnd } =
    useSubnetGroupListing(engineOrigin);
  const { remove } = useSubnetGroupActions(engineOrigin);
  const [accepted, accept] = useAcceptedOperation(items);
  const flash = usePageFlash();
  const handleFollow = useFollow();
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
  const selected = rows.find(({ name }) => name === selectedName);
  let deleteReason: string | undefined;
  if (deleteUnavailable) {
    deleteReason = `The emulator does not implement ${SUBNET_GROUP_OPERATIONS.delete}.`;
  } else if (selected === undefined) {
    deleteReason = 'Select one DB subnet group.';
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
      accept(SUBNET_GROUP_OPERATIONS.delete);
      flash.show([{ type: 'success', content: `DB subnet group ${nameIdentity(name)} deleted.` }]);
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, SUBNET_GROUP_OPERATIONS.delete);
      const item = actionFailureItem(refused, `Delete DB subnet group ${nameIdentity(name)}`, engineOrigin);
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
    <Button variant={variant} href={CREATE_SUBNET_GROUP_PATH} onFollow={handleFollow}>
      {CREATE_SUBNET_GROUP_TITLE}
    </Button>
  );

  const empty =
    failure !== undefined && failureState !== undefined ? (
      <RdsReadFailure
        failure={failure}
        state={failureState}
        guidance={refreshGuidance(accepted, SUBNET_GROUPS_TITLE)}
        onRetry={refresh}
      />
    ) : (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="s">
          <Box variant="strong" color="inherit">
            {pastEnd ? 'No DB subnet groups on this page.' : 'No DB subnet groups found.'}
          </Box>
          {!pastEnd && createButton('normal')}
        </SpaceBetween>
      </Box>
    );

  return (
    <>
      <Table<SubnetGroup>
        variant="full-page"
        items={rows}
        trackBy="name"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          setSelectedName(detail.selectedItems[0]?.name);
        }}
        ariaLabels={{
          selectionGroupLabel: 'DB subnet group selection',
          itemSelectionLabel: (_, { name }) => nameIdentity(name),
        }}
        columnDefinitions={columns}
        stickyColumns={{ first: 1 }}
        wrapLines
        loading={loading}
        loadingText={`Loading ${SUBNET_GROUPS_TITLE}`}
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
            {SUBNET_GROUPS_TITLE}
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
          header="Delete DB subnet group"
          body={
            <>
              Delete DB subnet group <NameText name={deletingName} />? This cannot be undone.
            </>
          }
          label={`Enter ${nameIdentity(deletingName)} to confirm.`}
          name={deletingName}
          // White space the page cannot show apart is easier to paste than to type.
          nameCopy={
            holdsHiddenWhiteSpace(deletingName) && (
              <CopyValue label={SUBNET_GROUP_NAME_LABEL} value={deletingName} kind="name" />
            )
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
