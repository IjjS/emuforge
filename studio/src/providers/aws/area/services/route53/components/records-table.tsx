import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { RecordRow } from '../records-api';
import { ZoneReadFailure } from './zone-details';

function RecordValue({ alias, values, healthCheckId }: RecordRow) {
  return (
    <>
      {alias === undefined ? (
        values.map((value, index) => (
          <div key={index}>
            <ValueText kind="text" value={value} />
          </div>
        ))
      ) : (
        <>
          <div>
            Alias to <ValueText kind="address" value={alias.dnsName} none="-" />
          </div>
          <div>
            Hosted zone <ValueText kind="name" value={alias.hostedZoneId} none="-" />
          </div>
          <div>Evaluate target health {alias.evaluateTargetHealth ? 'Yes' : 'No'}</div>
        </>
      )}
      {healthCheckId !== undefined && (
        <div>
          Health check <ValueText kind="name" value={healthCheckId} />
        </div>
      )}
    </>
  );
}

const columns: TableProps.ColumnDefinition<RecordRow>[] = [
  {
    id: 'name',
    header: 'Name',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ name }) => <ValueText kind="name" value={name} />,
  },
  { id: 'type', header: 'Type', cell: ({ type }) => <ValueText kind="fixed" value={type} /> },
  {
    id: 'routing',
    header: 'Routing',
    cell: ({ routing }) => (
      <>
        {routing.kind !== undefined && (
          <div>
            <ValueText kind="fixed" value={routing.kind} /> <ValueText kind="fixed" value={routing.value} />
          </div>
        )}
        <ValueText kind="name" value={routing.identifier} />
      </>
    ),
  },
  { id: 'ttl', header: 'TTL', cell: ({ ttl }) => <ValueText kind="fixed" value={ttl?.toString()} none="-" /> },
  { id: 'value', header: 'Value', minWidth: '24ch', cell: (record) => <RecordValue {...record} /> },
];

export function RecordsTable({
  listing,
  connection,
  selected,
  onSelect,
  actions,
}: {
  listing: TokenListing<RecordRow>;
  connection: AreaConnection;
  selected: RecordRow | undefined;
  onSelect: (row: RecordRow | undefined) => void;
  actions: ReactNode;
}) {
  const { failure } = listing;
  return (
    <Table<RecordRow>
      items={listing.items ?? []}
      columnDefinitions={columns}
      trackBy={({ name, type, routing }) => JSON.stringify([name, type, routing.identifier])}
      selectionType="single"
      selectedItems={selected === undefined ? [] : [selected]}
      onSelectionChange={({ detail }) => onSelect(detail.selectedItems[0])}
      ariaLabels={{
        selectionGroupLabel: 'Record selection',
        itemSelectionLabel: (_, { name, type, routing }) =>
          `Select ${nameIdentity(name)} ${type}${routing.identifier === undefined ? '' : ` ${nameIdentity(routing.identifier)}`}`,
      }}
      wrapLines
      loading={listing.loading}
      loadingText="Loading records"
      empty={
        failure !== undefined ? (
          <ZoneReadFailure
            failure={failure}
            connection={connection}
            resource="records"
            onRetry={listing.refresh}
          />
        ) : listing.pastEnd ? (
          <Box textAlign="center" variant="strong" color="inherit">
            No more records
          </Box>
        ) : undefined
      }
      header={
        <Header variant="h2" actions={actions}>
          Records
        </Header>
      }
      pagination={
        <Pagination
          currentPageIndex={listing.currentPage}
          pagesCount={listing.pagesCount}
          openEnd={listing.openEnd}
          onChange={({ detail }) => {
            onSelect(undefined);
            listing.goToPage(detail.currentPageIndex);
          }}
          ariaLabels={{
            nextPageLabel: 'Next page',
            previousPageLabel: 'Previous page',
            pageLabel: (page) => `Page ${String(page)}`,
          }}
        />
      }
    />
  );
}
