import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import CollectionPreferences from '@cloudscape-design/components/collection-preferences';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { useAreaModalRoot } from '../../../components/area-modal';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { WORK_GROUPS_TITLE } from '../entries';
import { itemPath, newPath, WORK_GROUPS_PATH } from '../paths';
import { useWorkGroupListing } from '../queries';
import { AthenaVisit } from '../shared/athena-visit';
import { AthenaReadFailure } from '../shared/read-failure';
import type { ListedWorkGroup } from '../shared/work-groups';

const PAGE_SIZE = 25;
const PAGE_SIZES = [5, 10, PAGE_SIZE, 50];

const STATE_TYPES: ReadonlyMap<string, StatusIndicatorProps.Type> = new Map([
  ['ENABLED', 'success'],
  ['DISABLED', 'stopped'],
]);

function GroupLink({ name }: { name: string }) {
  const follow = useFollow();
  return (
    <Link href={itemPath(WORK_GROUPS_PATH, name)} onFollow={follow}>
      <NameText name={name} />
    </Link>
  );
}

/** The selected version, and below it the one that runs when that is another, as for a selected `AUTO`. */
function EngineText({ engine }: { engine: ListedWorkGroup['EngineVersion'] }) {
  const { SelectedEngineVersion: selected, EffectiveEngineVersion: effective } = engine ?? {};
  return (
    <>
      <ValueText kind="fixed" value={selected} none="-" />
      {effective && effective !== selected && (
        <Box variant="small" display="block">
          Effective: <ValueText kind="fixed" value={effective} />
        </Box>
      )}
    </>
  );
}

const COLUMNS: TableProps.ColumnDefinition<ListedWorkGroup>[] = [
  { id: 'name', header: 'Name', isRowHeader: true, minWidth: '24ch', cell: ({ Name }) => <GroupLink name={Name} /> },
  {
    id: 'state',
    header: 'State',
    minWidth: '16ch',
    cell: ({ State }) =>
      State ? (
        <StatusIndicator type={STATE_TYPES.get(State) ?? 'info'}>
          <ValueText kind="fixed" value={State} />
        </StatusIndicator>
      ) : (
        '-'
      ),
  },
  {
    id: 'description',
    header: 'Description',
    minWidth: '24ch',
    cell: ({ Description }) => (
      <span style={{ whiteSpace: 'pre-wrap' }}>
        <ValueText kind="text" value={Description} none="-" />
      </span>
    ),
  },
  {
    id: 'engine',
    header: 'Engine version',
    minWidth: '28ch',
    cell: ({ EngineVersion }) => <EngineText engine={EngineVersion} />,
  },
  {
    id: 'created',
    header: 'Created',
    minWidth: '22ch',
    cell: ({ CreationTime }) => <ValueText kind="fixed" value={creationDateText(CreationTime)} />,
  },
];

function WorkGroupsTable() {
  const follow = useFollow();
  const modalRoot = useAreaModalRoot();
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const listing = useWorkGroupListing(pageSize);
  const { failure } = listing;
  const unavailable = failure?.kind === 'not-implemented';

  let empty = <Box color="inherit">No work groups found.</Box>;
  if (failure !== undefined) {
    empty = <AthenaReadFailure failure={failure} things="work groups" onRetry={listing.refresh} />;
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <Box color="inherit">No work groups found on this page.</Box>
        <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  }

  return (
    <Table
      variant="full-page"
      ariaLabels={{ tableLabel: WORK_GROUPS_TITLE }}
      items={listing.items ?? []}
      trackBy="Name"
      columnDefinitions={COLUMNS}
      wrapLines
      loading={listing.loading}
      loadingText="Loading work groups…"
      empty={empty}
      header={
        <Header
          variant="awsui-h1-sticky"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={listing.refresh} disabled={unavailable} />
              <Button variant="primary" href={newPath(WORK_GROUPS_PATH)} onFollow={follow}>
                Create work group
              </Button>
            </SpaceBetween>
          }
        >
          {WORK_GROUPS_TITLE}
        </Header>
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? (
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
            ariaLabels={{
              paginationLabel: 'Pages of work groups',
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
          />
        ) : undefined
      }
      preferences={
        <CollectionPreferences
          {...modalRoot}
          title="Preferences"
          confirmLabel="Confirm"
          cancelLabel="Cancel"
          closeAriaLabel="Close modal"
          disabled={unavailable}
          preferences={{ pageSize }}
          pageSizePreference={{
            title: 'Page size',
            options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} work groups` })),
          }}
          onConfirm={({ detail }) => setPageSize(detail.pageSize ?? pageSize)}
        />
      }
    />
  );
}

export function WorkGroupsPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('work groups');
  return (
    <AthenaVisit connection={connection}>
      <WorkGroupsTable />
    </AthenaVisit>
  );
}
