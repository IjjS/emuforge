import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure, type ReadFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { usePageSignal, failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DeleteStateMachineDialog } from '../components/delete-state-machine-dialog';
import { CREATE_STATE_MACHINE_PATH, machineHref, NONE, typeWord } from '../format';
import { OPERATIONS, type StateMachineRow } from '../machines-api';
import { useDeleteStateMachine, useStateMachineListing } from '../queries';

// Step Functions' state machines, S1 (issue 86, requirement S1; design tasks 1 and 6): every state machine of the
// emulator, a page of `ListStateMachines` at a time on the API's own tokens, in the emulator's order. `ListStateMachines`
// gives no status and has no filter, so the list has neither; the type and the creation time come from the answer.

/** The page's title, its `h1` and its crumb. */
export const STATE_MACHINES_TITLE = 'State machines';

const DESCRIPTION = 'A state machine is a workflow the local emulator runs, one execution at a time or many.';
const SELECT_FIRST = 'Select a state machine';
const READING = 'Reading the state machines';

type BodyState =
  { kind: 'loading' } | { kind: 'rows' } | { kind: 'empty' } | { kind: 'failure'; failure: ReadFailureState };

function bodyState(
  listing: { items: StateMachineRow[] | undefined; failure: RequestFailure | undefined },
  connection: AreaConnection,
): BodyState {
  if (listing.failure !== undefined) {
    return { kind: 'failure', failure: readFailureState(listing.failure, connection, 'state machine list') };
  }
  if (listing.items === undefined) {
    return { kind: 'loading' };
  }
  return listing.items.length > 0 ? { kind: 'rows' } : { kind: 'empty' };
}

/** The header's counter: the page's rows, with a plus while a next page follows ("(25+)"). */
function counterText(rows: number, openEnd: boolean): string {
  return `(${String(rows)}${openEnd ? '+' : ''})`;
}

/**
 * `/aws/states` and `/aws/states/state-machines`. Each open reads the list again from the emulator; a machine made
 * outside Studio is listed. "Delete" removes the selected machine after its name is typed.
 */
export function StateMachineListPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('state machines');
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const removeMachine = useDeleteStateMachine(connection.engineOrigin);
  const deleteRef = useRef<ButtonProps.Ref>(null);
  const [selectedArn, setSelectedArn] = useState<string>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<RequestFailure>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);

  const listing = useStateMachineListing(connection.engineOrigin);
  const { items, refresh, currentPage, goToPage } = listing;
  const loaded = items !== undefined && !listing.loading;
  const state = bodyState(listing, connection);

  const handleRetry = () => {
    setSelectedArn(undefined);
    goToPage(currentPage);
  };

  const rows: StateMachineRow[] = items ?? [];
  const selected = loaded ? rows.find((row) => row.arn === selectedArn) : undefined;

  const handleDelete = () => {
    if (selected === undefined) {
      return;
    }
    const { arn, name } = selected;
    const lastOnPage = rows.length === 1 && currentPage > 1;
    const signal = pageSignal();
    setDeleting(true);
    setDeleteFailure(undefined);
    removeMachine(arn, signal).then(
      () => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        setDeleteOpen(false);
        setSelectedArn(undefined);
        // The page shown is then empty: the list goes to its first page and reads it.
        if (lastOnPage) {
          goToPage(1);
        }
        flash.show([{ type: 'success', content: `State machine ${name} deleted.` }]);
        deleteRef.current?.focus();
      },
      (error: unknown) => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        const failure = failureOf(error, OPERATIONS.deleteStateMachine);
        if (failure.kind === 'not-implemented') {
          setDeleteUnavailable(true);
        }
        // The dialog stays open with the refusal; the machine stays selected and nothing is shown as deleted.
        setDeleteFailure(failure);
      },
    );
  };

  const columns: TableProps.ColumnDefinition<StateMachineRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '28ch',
      cell: (row) => (
        <Link href={machineHref(row.arn)} onFollow={handleFollow}>
          <ValueText kind="name" value={row.name} />
        </Link>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      cell: (row) => (
        <ValueText kind="fixed" value={row.type === undefined ? undefined : typeWord(row.type)} none={NONE} />
      ),
    },
    {
      id: 'created',
      header: 'Creation time',
      cell: (row) => <ValueText kind="text" value={creationDateText(row.creationDate)} />,
    },
  ];

  const createButton = (
    <Button variant="primary" href={CREATE_STATE_MACHINE_PATH} onFollow={handleFollow}>
      Create state machine
    </Button>
  );

  let empty = null;
  if (state.kind === 'empty') {
    empty = (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            No state machines
          </Box>
          <Box variant="p" color="inherit">
            The emulator holds no state machine yet.
          </Box>
        </SpaceBetween>
        <Box margin={{ top: 's' }}>{createButton}</Box>
      </Box>
    );
  } else if (state.kind === 'failure') {
    empty = <ReadFailure state={state.failure} onRetry={handleRetry} />;
  }

  return (
    <>
      <Table<StateMachineRow>
        variant="full-page"
        items={rows}
        trackBy="arn"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          setSelectedArn(detail.selectedItems[0]?.arn);
        }}
        ariaLabels={{
          selectionGroupLabel: 'State machine selection',
          itemSelectionLabel: (_, row) => row.name,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={state.kind === 'loading'}
        loadingText="Loading state machines"
        empty={empty}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={items === undefined ? undefined : counterText(items.length, listing.openEnd)}
            description={DESCRIPTION}
            actions={
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  disabled={listing.loading}
                  disabledReason={READING}
                  onClick={() => {
                    setSelectedArn(undefined);
                    refresh();
                  }}
                />
                <Button
                  ref={deleteRef}
                  disabled={selected === undefined}
                  disabledReason={SELECT_FIRST}
                  onClick={() => {
                    setDeleteFailure(undefined);
                    setDeleteOpen(true);
                  }}
                >
                  Delete
                </Button>
                {createButton}
              </SpaceBetween>
            }
          >
            {STATE_MACHINES_TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={!loaded}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => {
              setSelectedArn(undefined);
              goToPage(detail.currentPageIndex);
            }}
          />
        }
      />
      {selected !== undefined && (
        <DeleteStateMachineDialog
          visible={deleteOpen}
          name={selected.name}
          pending={deleting}
          unavailable={deleteUnavailable}
          failure={deleteFailure}
          engineOrigin={connection.engineOrigin}
          onConfirm={handleDelete}
          onDismiss={() => {
            setDeleteFailure(undefined);
            setDeleteOpen(false);
          }}
        />
      )}
    </>
  );
}
