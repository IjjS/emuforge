import type { ColumnInfo, Row } from '@aws-sdk/client-athena';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { AthenaReadFailure } from '../shared/read-failure';
import { OnDemand } from './on-demand';
import { Pages } from './pages';
import { useQueryResults } from './reads';
import { resultCell, type ResultMode, type ResultPage } from './requests';
import { unavailableReason } from './unavailable';
import { LiteralText, NoValue, Pairs, Returned } from './values';

const MODES: readonly { value: ResultMode; label: string; description: string }[] = [
  { value: 'rows', label: 'Rows', description: 'Rows show the returned data.' },
  { value: 'manifest', label: 'Manifest', description: 'Manifest requests the files reported for this execution.' },
];

/** One value. A badge stands for what is no text, so a text that reads the same is told from it. */
function Cell({ row, at, mode }: { row: Row; at: number; mode: ResultMode }) {
  const cell = resultCell(row.Data?.[at]);
  switch (cell.kind) {
    case 'text':
      return <LiteralText text={cell.text} kind={mode === 'manifest' ? 'address' : 'text'} />;
    case 'null':
      return <Badge>NULL value</Badge>;
    case 'empty':
      return <Badge>Empty text</Badge>;
    case 'missing':
      return <NoValue />;
  }
}

/** The columns by position, as many as the metadata or the longest row has. A name can come twice, or not at all. */
function columnsOf({ columns, rows }: ResultPage, mode: ResultMode): TableProps.ColumnDefinition<PlacedRow>[] {
  const count = Math.max(columns.length, ...rows.map(({ Data }) => Data?.length ?? 0));
  return Array.from({ length: count }, (_, at) => {
    const { Label: label, Name: name, Type: type } = columns[at] ?? {};
    return {
      id: String(at),
      header: (
        <>
          {label || name || `Column ${String(at + 1)}`}
          {type && (
            <Box variant="small" display="block">
              {type}
            </Box>
          )}
        </>
      ),
      minWidth: '16ch',
      cell: ({ row }) => <Cell row={row} at={at} mode={mode} />,
    };
  });
}

interface PlacedRow {
  at: string;
  row: Row;
}

type PlacedColumn = ColumnInfo & { at: number };

const METADATA_COLUMNS: TableProps.ColumnDefinition<PlacedColumn>[] = [
  { id: 'at', header: 'Position', minWidth: '12ch', cell: ({ at }) => at },
  {
    id: 'name',
    header: 'Name',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ Name }) => <Returned value={Name} kind="name" />,
  },
  { id: 'label', header: 'Label', minWidth: '24ch', cell: ({ Label }) => <Returned value={Label} kind="name" /> },
  { id: 'type', header: 'Type', minWidth: '16ch', cell: ({ Type }) => <Returned value={Type} /> },
  {
    id: 'catalog',
    header: 'Catalog',
    minWidth: '16ch',
    cell: (column) => <Returned value={column.CatalogName} kind="name" />,
  },
  {
    id: 'schema',
    header: 'Schema',
    minWidth: '16ch',
    cell: (column) => <Returned value={column.SchemaName} kind="name" />,
  },
  {
    id: 'table',
    header: 'Table',
    minWidth: '16ch',
    cell: (column) => <Returned value={column.TableName} kind="name" />,
  },
  { id: 'precision', header: 'Precision', minWidth: '16ch', cell: ({ Precision }) => <Returned value={Precision} /> },
  { id: 'scale', header: 'Scale', minWidth: '12ch', cell: ({ Scale }) => <Returned value={Scale} /> },
  { id: 'nullable', header: 'Nullable', minWidth: '16ch', cell: ({ Nullable }) => <Returned value={Nullable} /> },
  {
    id: 'case',
    header: 'Case sensitive',
    minWidth: '16ch',
    cell: (column) => <Returned value={column.CaseSensitive} />,
  },
];

function ColumnMetadata({ columns }: { columns: readonly ColumnInfo[] }) {
  if (columns.length === 0) return <Box color="text-body-secondary">No column details returned.</Box>;
  return (
    <ExpandableSection headerText="Column details">
      <Table
        variant="embedded"
        ariaLabels={{ tableLabel: 'Column details' }}
        items={columns.map((column, at) => ({ ...column, at: at + 1 }))}
        trackBy={({ at }) => String(at)}
        columnDefinitions={METADATA_COLUMNS}
        wrapLines
      />
    </ExpandableSection>
  );
}

function ShownPage({ page, mode }: { page: ResultPage; mode: ResultMode }) {
  return (
    <SpaceBetween size="m">
      <Pairs items={[{ label: 'Update count', value: <Returned value={page.updateCount} /> }]} />
      {page.rows.length === 0 ? (
        <Box>No rows returned.</Box>
      ) : (
        <Table
          variant="embedded"
          ariaLabels={{ tableLabel: 'Query results' }}
          items={page.rows.map((row, at) => ({ row, at: String(at) }))}
          trackBy="at"
          columnDefinitions={columnsOf(page, mode)}
          wrapLines
        />
      )}
      <ColumnMetadata columns={page.columns} />
    </SpaceBetween>
  );
}

interface QueryResultsProps {
  id: string;
  pending: boolean;
  /** Said of an execution that failed. Its results can still be asked for, and what the emulator answers is shown. */
  failed?: string | undefined;
}

export function QueryResults({ id, pending, failed }: QueryResultsProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ResultMode>('rows');
  const listing = useQueryResults(id, mode, pending, open);
  const { failure, loading, refresh } = listing;
  const unavailable = unavailableReason(failure);
  const page = listing.items?.[0];
  return (
    <OnDemand
      title="Results"
      what="results"
      closed={failed ?? 'The results are read when you show them.'}
      open={open}
      onToggle={setOpen}
      actions={
        <Button
          iconName="refresh"
          ariaLabel="Refresh results"
          disabled={unavailable !== undefined}
          disabledReason={unavailable}
          onClick={refresh}
        />
      }
    >
      <SpaceBetween size="m">
        {failed !== undefined && <Box color="text-body-secondary">{failed}</Box>}
        <FormField label="Result type">
          <RadioGroup
            items={MODES}
            value={mode}
            onChange={({ detail }) => setMode(MODES.find(({ value }) => value === detail.value)?.value ?? mode)}
          />
        </FormField>
        {mode === 'rows' && <Box color="text-body-secondary">Rows appear as returned, including any headings.</Box>}
        {loading && (
          <Box nativeAttributes={{ role: 'status' }}>
            <StatusIndicator type="loading">Loading query results…</StatusIndicator>
          </Box>
        )}
        {failure !== undefined && <AthenaReadFailure failure={failure} things="query results" onRetry={refresh} />}
        {page !== undefined && <ShownPage page={page} mode={mode} />}
        <Pages listing={listing} of="query results" />
      </SpaceBetween>
    </OnDemand>
  );
}
