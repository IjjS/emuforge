import type { ExecutionStatus } from '@aws-sdk/client-sfn';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useImperativeHandle, useState, type Ref } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, ReadFailure } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { EXECUTION_STATUSES, executionHref, executionName, executionStatusWord, NONE } from '../format';
import type { ExecutionRow } from '../machine-api';
import { useExecutionListing } from '../queries';

// A Standard state machine's executions on S3 (issue 86, requirement S3; design task 1): a page of `ListExecutions` at
// a time on the API's own tokens, newest first as the emulator gives them, narrowed to one status or all. A change of
// the status starts again at the first page.

/** What the page asks of the table: its shown page read again ("Refresh" of the page). */
export interface ExecutionsTableRef {
  refresh: () => void;
}

interface ExecutionsTableProps {
  connection: AreaConnection;
  /** The machine's ARN, as the emulator gave it. */
  arn: string;
  /** Whether the executions are read at all. */
  enabled?: boolean;
  ref?: Ref<ExecutionsTableRef>;
}

const ALL = 'all';
const ALL_OPTION: SelectProps.Option = { value: ALL, label: 'All statuses' };
const STATUS_OPTIONS: readonly SelectProps.Option[] = [
  ALL_OPTION,
  ...EXECUTION_STATUSES.map((status) => ({ value: status, label: executionStatusWord(status) })),
];

/** The status choice's description. */
export const STATUS_DESCRIPTION = 'Shows the executions of one status.';

const STATUS_TYPES: Readonly<Record<string, StatusIndicatorProps.Type>> = {
  RUNNING: 'in-progress',
  SUCCEEDED: 'success',
  FAILED: 'error',
  TIMED_OUT: 'error',
  ABORTED: 'stopped',
  PENDING_REDRIVE: 'pending',
};

function ExecutionStatusText({ status }: { status: string | undefined }) {
  const type = status === undefined ? undefined : STATUS_TYPES[status];
  const word = executionStatusWord(status);
  return type === undefined ? (
    <ValueText kind="fixed" value={word} />
  ) : (
    <StatusIndicator type={type} wrapText={false}>
      {word}
    </StatusIndicator>
  );
}

function rowName(row: ExecutionRow): string {
  return row.name ?? executionName(row.arn)?.name ?? row.arn;
}

export function ExecutionsTable({ connection, arn, enabled = true, ref }: ExecutionsTableProps) {
  const handleFollow = useFollow();
  const [status, setStatus] = useState<ExecutionStatus>();
  const listing = useExecutionListing(connection.engineOrigin, arn, status, enabled);
  const { items, currentPage, goToPage, refresh } = listing;
  useImperativeHandle(ref, () => ({ refresh }), [refresh]);
  const loaded = items !== undefined && !listing.loading;
  const failure =
    listing.failure === undefined ? undefined : readFailureState(listing.failure, connection, 'executions');

  const columns: TableProps.ColumnDefinition<ExecutionRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '24ch',
      cell: (row) => (
        <Link href={executionHref(row.arn)} onFollow={handleFollow}>
          <ValueText kind="name" value={rowName(row)} />
        </Link>
      ),
    },
    { id: 'status', header: 'Status', minWidth: '20ch', cell: (row) => <ExecutionStatusText status={row.status} /> },
    {
      id: 'started',
      header: 'Start time',
      minWidth: '24ch',
      cell: (row) => <ValueText kind="fixed" value={creationDateText(row.startDate)} />,
    },
    {
      id: 'stopped',
      header: 'Stop time',
      minWidth: '24ch',
      cell: (row) => (
        <ValueText kind="fixed" value={row.stopDate === undefined ? NONE : creationDateText(row.stopDate)} />
      ),
    },
  ];

  let empty = null;
  if (failure !== undefined) {
    empty = (
      <ReadFailure
        state={failure}
        onRetry={() => {
          goToPage(currentPage);
        }}
      />
    );
  } else if (items !== undefined) {
    empty = (
      <Box textAlign="center" color="inherit">
        <Box variant="strong" color="inherit">
          {listing.pastEnd
            ? 'No more executions'
            : status === undefined
              ? 'No executions'
              : 'No executions with this status'}
        </Box>
      </Box>
    );
  }

  const selected = STATUS_OPTIONS.find((option) => option.value === (status ?? ALL)) ?? ALL_OPTION;

  return (
    <Table<ExecutionRow>
      items={items ?? []}
      trackBy="arn"
      columnDefinitions={columns}
      wrapLines
      stickyColumns={{ first: 1 }}
      loading={listing.loading}
      loadingText="Loading executions"
      empty={empty}
      ariaLabels={{ tableLabel: 'Executions' }}
      header={
        <Header
          variant="h2"
          actions={
            <Button
              iconName="refresh"
              ariaLabel="Refresh executions"
              disabled={listing.loading}
              disabledReason="Reading the executions"
              onClick={() => {
                refresh();
              }}
            />
          }
        >
          Executions
        </Header>
      }
      filter={
        <FormField label="Status" description={STATUS_DESCRIPTION}>
          <Select
            selectedOption={selected}
            options={STATUS_OPTIONS}
            onChange={({ detail }) => {
              const value = detail.selectedOption.value;
              setStatus(value === undefined || value === ALL ? undefined : (value as ExecutionStatus));
            }}
          />
        </FormField>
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
