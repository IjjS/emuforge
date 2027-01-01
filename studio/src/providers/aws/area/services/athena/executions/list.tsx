import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import CollectionPreferences from '@cloudscape-design/components/collection-preferences';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState, type ReactNode } from 'react';

import { useAreaModalRoot } from '../../../components/area-modal';
import { creationDateText } from '../../../components/format-date';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, newPath, QUERY_EXECUTIONS_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { refusalText, type BatchRow } from '../shared/batch';
import { AthenaReadFailure } from '../shared/read-failure';
import { useWorkGroupScope } from '../shared/scope';
import { ScopeField } from '../shared/scope-field';
import { bytesText, durationText } from './format';
import { Pages } from './pages';
import { useQueryExecutionHistory } from './reads';
import type { ExecutionSummary } from './requests';
import { unavailableReason } from './unavailable';
import { StateText } from './values';

export const QUERY_EXECUTIONS_TITLE = 'Query executions';

const PAGE_SIZE = 25;
const PAGE_SIZES = [5, 10, PAGE_SIZE, 50];

/** An ID of the list, with its summary once that is read. */
interface HistoryRow {
  id: string;
  workGroup: string;
  summary: BatchRow<ExecutionSummary> | 'loading' | 'failed';
}

function ExecutionLink({ id, workGroup }: { id: string; workGroup: string }) {
  const follow = useFollow();
  return (
    <Link href={itemPath(QUERY_EXECUTIONS_PATH, id, workGroup)} onFollow={follow}>
      <ValueText kind="name" value={id} />
    </Link>
  );
}

function StateCell({ summary }: Pick<HistoryRow, 'summary'>) {
  if (summary === 'loading') return <StatusIndicator type="loading">Loading…</StatusIndicator>;
  if (summary === 'failed') return <StatusIndicator type="warning">Details unavailable</StatusIndicator>;
  if (summary.refusal === undefined) return <StateText state={summary.value.state} none="-" />;
  return (
    <>
      <StatusIndicator type="warning">Details unavailable</StatusIndicator>
      <Box variant="small" display="block">
        <ValueText kind="text" value={refusalText(summary.refusal)} />
      </Box>
    </>
  );
}

/** A cell that says nothing until the summary is read. "-" is for a value the summary does not have. */
function summaryCell(read: (summary: ExecutionSummary) => ReactNode) {
  function SummaryCell({ summary }: HistoryRow) {
    return typeof summary === 'object' && summary.value !== undefined ? read(summary.value) : null;
  }
  return SummaryCell;
}

/** The state leads, so a narrow screen tells runs apart. An ID wraps before a column is pushed out of a wide one. */
const COLUMNS: TableProps.ColumnDefinition<HistoryRow>[] = [
  { id: 'state', header: 'State', minWidth: '17ch', cell: ({ summary }) => <StateCell summary={summary} /> },
  {
    id: 'id',
    header: 'Query execution ID',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ id, workGroup }) => <ExecutionLink id={id} workGroup={workGroup} />,
  },
  {
    id: 'submitted',
    header: 'Submitted',
    minWidth: '24ch',
    cell: summaryCell(({ submittedAt }) => <ValueText kind="fixed" value={creationDateText(submittedAt)} />),
  },
  {
    id: 'duration',
    header: 'Duration',
    minWidth: '13ch',
    cell: summaryCell(({ durationMillis }) => <ValueText kind="fixed" value={durationText(durationMillis)} none="-" />),
  },
  {
    id: 'scanned',
    header: 'Data scanned',
    minWidth: '16ch',
    cell: summaryCell(({ scannedBytes }) => <ValueText kind="fixed" value={bytesText(scannedBytes)} none="-" />),
  },
  {
    id: 'group',
    header: 'Work group',
    minWidth: '16ch',
    cell: summaryCell(({ workGroup }) => <ValueText kind="name" value={workGroup} none="-" />),
  },
];

interface HistoryTableProps {
  workGroup: string;
  pageSize: number;
  onPageSize: (size: number) => void;
}

function HistoryTable({ workGroup, pageSize, onPageSize }: HistoryTableProps) {
  const modalRoot = useAreaModalRoot();
  const { listing, summaries } = useQueryExecutionHistory(workGroup, pageSize);
  const { failure } = listing;
  const unavailable = unavailableReason(failure);
  const missing = summaries.failure === undefined ? 'loading' : 'failed';
  const rows = (listing.items ?? []).map(({ id }, at): HistoryRow => ({
    id,
    workGroup,
    summary: summaries.value?.[at] ?? missing,
  }));

  let empty = <Box color="inherit">No query executions found.</Box>;
  if (failure !== undefined) {
    empty = <AthenaReadFailure failure={failure} things="query executions" onRetry={listing.refresh} />;
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <Box color="inherit">No query executions found on this page.</Box>
        <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  }

  return (
    <SpaceBetween size="l">
      {summaries.failure !== undefined && (
        <Container>
          <AthenaReadFailure failure={summaries.failure} things="query execution details" onRetry={summaries.refresh} />
        </Container>
      )}
      <Table
        ariaLabels={{ tableLabel: QUERY_EXECUTIONS_TITLE }}
        items={rows}
        trackBy="id"
        columnDefinitions={COLUMNS}
        wrapLines
        loading={listing.loading}
        loadingText="Loading query executions…"
        empty={empty}
        header={
          <Header
            variant="h2"
            actions={
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={listing.refresh}
                disabled={unavailable !== undefined}
                disabledReason={unavailable}
              />
            }
          >
            History
          </Header>
        }
        pagination={<Pages listing={listing} of="query executions" />}
        preferences={
          <CollectionPreferences
            {...modalRoot}
            title="Preferences"
            confirmLabel="Confirm"
            cancelLabel="Cancel"
            closeAriaLabel="Close modal"
            disabled={unavailable !== undefined}
            preferences={{ pageSize }}
            pageSizePreference={{
              title: 'Page size',
              options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} query executions` })),
            }}
            onConfirm={({ detail }) => onPageSize(detail.pageSize ?? pageSize)}
          />
        }
      />
    </SpaceBetween>
  );
}

function History() {
  const follow = useFollow();
  const scope = useWorkGroupScope();
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <Button
            variant="primary"
            href={newPath(QUERY_EXECUTIONS_PATH, scope.group?.Name ?? scope.requested)}
            onFollow={follow}
          >
            Run query
          </Button>
        }
      >
        {QUERY_EXECUTIONS_TITLE}
      </Header>
      <ScopeField scope={scope} />
      {scope.state === 'listed' && (
        <HistoryTable workGroup={scope.group.Name} pageSize={pageSize} onPageSize={setPageSize} />
      )}
    </SpaceBetween>
  );
}

/** The executions of the work group that the address names. */
export function QueryExecutionsPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('query executions');
  return (
    <AthenaVisit connection={connection}>
      <History />
    </AthenaVisit>
  );
}
