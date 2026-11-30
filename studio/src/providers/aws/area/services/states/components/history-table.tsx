import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useImperativeHandle, type Ref } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import type { HistoryRow } from '../execution-api';
import { NONE } from '../format';
import { readingText } from '../json-text';
import { useExecutionHistory } from '../queries';

// An execution's history on S6 (issue 86, requirement S6; design task 3): a page of `GetExecutionHistory` at a time on
// the API's own tokens, oldest first as the emulator gives them. Per event its ID, its type, the state it names, its
// time, and what it carries: an input, an output, an error and a cause. While the execution runs the shown page is
// read again in place every 2 seconds.

/** What the page asks of the table: its shown page read again ("Refresh" of the page, after a change). */
export interface HistoryTableRef {
  refresh: () => void;
}

interface HistoryTableProps {
  connection: AreaConnection;
  /** The execution's ARN, as the emulator gave it. */
  arn: string;
  /** The execution is running: the shown page is read again every 2 seconds. */
  running: boolean;
  /** Whether the history is read at all. */
  enabled?: boolean;
  ref?: Ref<HistoryTableRef>;
}

function Carried({ label, value, indent }: { label: string; value: string | undefined; indent: boolean }) {
  if (value === undefined) return null;
  const shown = indent ? readingText(value).shown : value;
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <Box variant="code" display="block">
        <span style={{ whiteSpace: 'pre-wrap' }}>
          <ValueText kind="text" value={shown} />
        </span>
      </Box>
    </div>
  );
}

/** What an event carries: its input, output, error and cause, each only when it has one. */
function Details({ row }: { row: HistoryRow }) {
  if (row.input === undefined && row.output === undefined && row.error === undefined && row.cause === undefined) {
    return <ValueText kind="fixed" value={NONE} />;
  }
  return (
    <SpaceBetween size="xxs">
      <Carried label="Input" value={row.input} indent />
      <Carried label="Output" value={row.output} indent />
      <Carried label="Error" value={row.error} indent={false} />
      <Carried label="Cause" value={row.cause} indent={false} />
    </SpaceBetween>
  );
}

const COLUMNS: TableProps.ColumnDefinition<HistoryRow>[] = [
  {
    id: 'id',
    header: 'ID',
    isRowHeader: true,
    width: 80,
    minWidth: 80,
    cell: (row) => <ValueText kind="fixed" value={String(row.id)} />,
  },
  { id: 'type', header: 'Type', minWidth: 200, cell: (row) => <ValueText kind="name" value={row.type} none={NONE} /> },
  {
    id: 'state',
    header: 'State',
    minWidth: 160,
    cell: (row) => <ValueText kind="name" value={row.stateName} none={NONE} />,
  },
  {
    id: 'time',
    header: 'Time',
    minWidth: 200,
    cell: (row) => <ValueText kind="fixed" value={creationDateText(row.timestamp)} />,
  },
  { id: 'details', header: 'Details', minWidth: 320, cell: (row) => <Details row={row} /> },
];

export function HistoryTable({ connection, arn, running, enabled = true, ref }: HistoryTableProps) {
  const listing = useExecutionHistory(connection.engineOrigin, arn, running, enabled);
  const { items, currentPage, goToPage, refresh } = listing;
  useImperativeHandle(ref, () => ({ refresh }), [refresh]);
  const loaded = items !== undefined && !listing.loading;
  const failure = listing.failure === undefined ? undefined : readFailureState(listing.failure, connection, 'history');

  let empty = null;
  if (failure !== undefined) {
    empty = <ReadFailure state={failure} onRetry={refresh} />;
  } else if (items !== undefined) {
    empty = (
      <Box textAlign="center" color="inherit">
        <Box variant="strong" color="inherit">
          {listing.pastEnd ? 'No more events' : 'No events'}
        </Box>
      </Box>
    );
  }

  return (
    <Table<HistoryRow>
      items={items ?? []}
      trackBy="id"
      columnDefinitions={COLUMNS}
      wrapLines
      stickyColumns={{ first: 1 }}
      loading={listing.loading}
      loadingText="Loading history"
      empty={empty}
      ariaLabels={{ tableLabel: 'History' }}
      header={
        <Header
          variant="h2"
          actions={
            <Button
              iconName="refresh"
              ariaLabel="Refresh history"
              disabled={listing.loading}
              disabledReason="Reading the history"
              onClick={refresh}
            />
          }
        >
          History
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
            goToPage(detail.currentPageIndex);
          }}
        />
      }
    />
  );
}
