import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import CollectionPreferences from '@cloudscape-design/components/collection-preferences';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState, type ReactNode } from 'react';

import { useAreaModalRoot } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, NAMED_QUERIES_PATH, newPath } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { refusalText, type BatchRow } from '../shared/batch';
import { AthenaReadFailure } from '../shared/read-failure';
import { useWorkGroupScope, type WorkGroupScope } from '../shared/scope';
import { ScopeField } from '../shared/scope-field';
import { useNamedQueryList } from './queries';
import type { NamedQuerySummary } from './requests';
import { CREATE_NAMED_QUERY_TITLE, NAMED_QUERIES, NAMED_QUERIES_TITLE } from './titles';
import { unavailableReason } from './unavailable';

const PAGE_SIZE = 25;
const PAGE_SIZES = [5, 10, PAGE_SIZE, 50];

/** One listed ID with what is known of its query. */
interface Row {
  id: string;
  /** Absent while the summaries are read, and when that read failed. */
  found: BatchRow<NamedQuerySummary> | undefined;
  loading: boolean;
}

function QueryLink({ id, workGroup, children }: { id: string; workGroup: string | undefined; children: ReactNode }) {
  const follow = useFollow();
  return (
    <Link href={itemPath(NAMED_QUERIES_PATH, id, workGroup)} onFollow={follow}>
      {children}
    </Link>
  );
}

/**
 * The name leads to the query. Where there is none, the ID beside it does. The columns fit the table of a 1280 px window
 * without scrolling, and the first two fit that of a 390 px one.
 */
function columns(workGroup: string | undefined): TableProps.ColumnDefinition<Row>[] {
  return [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '24ch',
      cell: ({ id, found, loading }) => {
        if (loading) return <Box color="text-status-inactive">Loading…</Box>;
        if (found?.refusal !== undefined) {
          return (
            <>
              <StatusIndicator type="warning">Details not returned</StatusIndicator>
              <Box variant="small" display="block">
                <ValueText kind="text" value={refusalText(found.refusal)} />
              </Box>
            </>
          );
        }
        return found?.value.name ? (
          <QueryLink id={id} workGroup={workGroup}>
            <NameText name={found.value.name} />
          </QueryLink>
        ) : (
          '-'
        );
      },
    },
    {
      id: 'id',
      header: 'Query ID',
      // A whole ID on one line, or on a narrow screen all of it on a few lines beside the name.
      minWidth: 'min(calc(36ch + 32px), 40vw)',
      cell: ({ id, found }) => {
        const text = <ValueText kind="name" value={id} />;
        return found?.value?.name ? (
          text
        ) : (
          <QueryLink id={id} workGroup={workGroup}>
            {text}
          </QueryLink>
        );
      },
    },
    {
      id: 'database',
      header: 'Database',
      minWidth: '14ch',
      cell: ({ found }) => <NameText name={found?.value?.database} none="-" />,
    },
    {
      id: 'group',
      header: 'Work group',
      minWidth: '16ch',
      cell: ({ found }) => <NameText name={found?.value?.workGroup} none="-" />,
    },
    {
      id: 'description',
      header: 'Description',
      minWidth: '22ch',
      cell: ({ found }) => (
        <span style={{ whiteSpace: 'pre-wrap' }}>
          <ValueText kind="text" value={found?.value?.description} none="-" />
        </span>
      ),
    },
  ];
}

/** What stands in the place of the rows while no group is settled. The group's field says why. */
function unscopedText({ state }: WorkGroupScope): string {
  return state === 'failed'
    ? 'The named queries were not read, because the work group could not be loaded.'
    : 'Choose a work group to see its named queries.';
}

function NamedQueriesTable() {
  const follow = useFollow();
  const modalRoot = useAreaModalRoot();
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const scope = useWorkGroupScope();
  const workGroup = scope.group?.Name;
  const { listing, summaries } = useNamedQueryList(workGroup, pageSize);
  const { failure } = listing;
  // Refresh, another page and another page size all repeat the operation that the emulator does not implement.
  const unavailable = unavailableReason(scope.failure ?? failure);
  const rows = listing.items?.map((id, at): Row => ({ id, found: summaries.value?.[at], loading: summaries.loading }));

  let empty: ReactNode = <Box color="inherit">No named queries found.</Box>;
  if (scope.state !== 'listed') {
    empty = <Box color="inherit">{unscopedText(scope)}</Box>;
  } else if (failure !== undefined) {
    empty = <AthenaReadFailure failure={failure} things={NAMED_QUERIES} onRetry={listing.refresh} />;
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <Box color="inherit">No named queries found on this page.</Box>
        <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  }

  return (
    <Table
      variant="full-page"
      ariaLabels={{ tableLabel: NAMED_QUERIES_TITLE }}
      items={rows ?? []}
      trackBy="id"
      columnDefinitions={columns(workGroup)}
      wrapLines
      loading={scope.state === 'resolving' || listing.loading}
      loadingText="Loading named queries…"
      empty={empty}
      header={
        <Header
          variant="awsui-h1-sticky"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={scope.state === 'listed' ? listing.refresh : scope.refresh}
                disabled={unavailable !== undefined}
                disabledReason={unavailable}
              />
              <Button
                variant="primary"
                href={newPath(NAMED_QUERIES_PATH, workGroup ?? scope.requested)}
                onFollow={follow}
              >
                {CREATE_NAMED_QUERY_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {NAMED_QUERIES_TITLE}
        </Header>
      }
      filter={
        <SpaceBetween size="s">
          <ScopeField scope={scope} />
          {summaries.failure !== undefined && (
            <AthenaReadFailure
              failure={summaries.failure}
              things="details of these named queries"
              onRetry={summaries.refresh}
            />
          )}
        </SpaceBetween>
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? (
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={unavailable !== undefined}
            onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
            ariaLabels={{
              paginationLabel: 'Pages of named queries',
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
          disabled={unavailable !== undefined}
          preferences={{ pageSize }}
          pageSizePreference={{
            title: 'Page size',
            options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} named queries` })),
          }}
          onConfirm={({ detail }) => setPageSize(detail.pageSize ?? pageSize)}
        />
      }
    />
  );
}

export function NamedQueriesPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources(NAMED_QUERIES);
  return (
    <AthenaVisit connection={connection}>
      <NamedQueriesTable />
    </AthenaVisit>
  );
}
