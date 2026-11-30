import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { readFailureState, ReadFailure, type ReadFailureState } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DeleteStateMachineDialog } from '../components/delete-state-machine-dialog';
import { CREATE_STATE_MACHINE_PATH, machineHref, machineLabel, typeWord } from '../format';
import { OPERATIONS, type StateMachineRow } from '../machines-api';
import { isHiddenMachine, useDeleteStateMachine, useHiddenMachines, useStateMachineListing } from '../queries';

// Step Functions' state machines, S1 (issue 86, requirement S1; design tasks 1 and 6): every state machine of the
// emulator, a page of `ListStateMachines` at a time on the API's own tokens, in the emulator's order. `ListStateMachines`
// gives no status and has no filter, so the list has neither; the type and the creation time come from the answer.

/** The page's title, its `h1` and its crumb. */
export const STATE_MACHINES_TITLE = 'State machines';

const SELECT_FIRST = 'Select a state machine.';
const READING = 'Reading the state machines';

/** A read's state: loading, its rows or none, or the failure of the read. */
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
  // The selected row is kept as the page last showed it, so the selection and an open dialog hold through a read.
  const [selected, setSelected] = useState<StateMachineRow>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<RequestFailure>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);

  const listing = useStateMachineListing(connection.engineOrigin);
  const { items, refresh, currentPage, goToPage } = listing;
  const loaded = items !== undefined && !listing.loading;
  // A machine deleted is left out while a read still holds it with the ARN and creation date recorded: the emulator may
  // still list it right after. The record is kept in the query client, so a delete from S3 is left out here too; a machine
  // made again has a new creation date and is shown.
  const { hidden, forget } = useHiddenMachines(connection.engineOrigin);
  const shown = items === undefined ? undefined : items.filter((row) => !isHiddenMachine(hidden, row));
  const [readItems, setReadItems] = useState(items);
  if (readItems !== items) {
    // A new read: a selected machine it no longer shows is not selected any more, unless its dialog is open.
    setReadItems(items);
    if (
      shown !== undefined &&
      selected !== undefined &&
      !deleteOpen &&
      !shown.some((row) => row.arn === selected.arn)
    ) {
      setSelected(undefined);
    }
  }
  useEffect(() => {
    // A machine the read holds under a recorded ARN with another creation date is a new one: the record is dropped.
    if (items !== undefined) {
      forget(items);
    }
  }, [items, forget]);
  const state = bodyState({ items: shown, failure: listing.failure }, connection);
  const rows: StateMachineRow[] = shown ?? [];

  const handleRetry = () => {
    goToPage(currentPage);
  };

  const handleDelete = () => {
    if (selected === undefined) {
      return;
    }
    const name = machineLabel(selected);
    const lastOnPage = rows.length === 1 && currentPage > 1;
    const signal = pageSignal();
    setDeleting(true);
    setDeleteFailure(undefined);
    removeMachine(selected.arn, selected.creationDate, signal).then(
      () => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        setDeleteOpen(false);
        setSelected(undefined);
        // The page shown is then empty: the list goes to its first page and reads it.
        if (lastOnPage) {
          goToPage(1);
        }
        flash.show([
          {
            type: 'success',
            content: (
              <>
                State machine <NameText name={name} /> deleted.
              </>
            ),
          },
        ]);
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
          <ValueText kind="name" value={machineLabel(row)} />
        </Link>
      ),
    },
    { id: 'type', header: 'Type', cell: (row) => <ValueText kind="fixed" value={typeWord(row.type)} /> },
    {
      id: 'created',
      header: 'Creation time',
      cell: (row) => <ValueText kind="fixed" value={creationDateText(row.creationDate)} />,
    },
  ];

  const createButton = (primary: boolean) => (
    <Button variant={primary ? 'primary' : 'normal'} href={CREATE_STATE_MACHINE_PATH} onFollow={handleFollow}>
      Create state machine
    </Button>
  );

  let empty = null;
  if (state.kind === 'empty') {
    empty = (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            {listing.pastEnd ? 'No more state machines' : 'No state machines'}
          </Box>
        </SpaceBetween>
        {!listing.pastEnd && <Box margin={{ top: 's' }}>{createButton(false)}</Box>}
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
          setSelected(detail.selectedItems[0]);
        }}
        ariaLabels={{
          selectionGroupLabel: 'State machine selection',
          itemSelectionLabel: (_, row) => machineLabel(row),
        }}
        columnDefinitions={columns}
        wrapLines
        loading={state.kind === 'loading'}
        loadingText="Loading state machines"
        empty={empty}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={shown === undefined ? undefined : counterText(shown.length, listing.openEnd)}
            actions={
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  disabled={listing.loading}
                  disabledReason={READING}
                  onClick={() => {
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
                {createButton(true)}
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
              setSelected(undefined);
              goToPage(detail.currentPageIndex);
            }}
          />
        }
      />
      {selected !== undefined && (
        <DeleteStateMachineDialog
          visible={deleteOpen}
          name={machineLabel(selected)}
          pending={deleting}
          unavailable={deleteUnavailable}
          failure={deleteFailure}
          engineOrigin={connection.engineOrigin}
          onConfirm={handleDelete}
          onDismiss={() => {
            setDeleteFailure(undefined);
            setDeleteOpen(false);
            // A row that went while the dialog was open leaves no selection behind.
            if (!shown?.some((row) => row.arn === selected.arn)) {
              setSelected(undefined);
            }
          }}
        />
      )}
    </>
  );
}
