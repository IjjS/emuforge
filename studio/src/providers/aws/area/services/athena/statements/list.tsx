import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import CollectionPreferences from '@cloudscape-design/components/collection-preferences';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { useAreaModalRoot } from '../../../components/area-modal';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { itemPath, newPath, PREPARED_STATEMENTS_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { AthenaReadFailure } from '../shared/read-failure';
import { useWorkGroupScope } from '../shared/scope';
import { ScopeField } from '../shared/scope-field';
import { useStatementListing } from './queries';
import type { ListedStatement } from './requests';

const PAGE_SIZE = 25;
const PAGE_SIZES = [5, 10, PAGE_SIZE, 50];

function StatementLink({ name, workGroup }: { name: string; workGroup: string }) {
  const follow = useFollow();
  return (
    <Link href={itemPath(PREPARED_STATEMENTS_PATH, name, workGroup)} onFollow={follow}>
      <NameText name={name} />
    </Link>
  );
}

function columnsOf(workGroup: string): TableProps.ColumnDefinition<ListedStatement>[] {
  return [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '24ch',
      cell: ({ StatementName }) => <StatementLink name={StatementName} workGroup={workGroup} />,
    },
    {
      id: 'modified',
      header: 'Last modified',
      minWidth: '22ch',
      cell: ({ LastModifiedTime }) => <ValueText kind="fixed" value={creationDateText(LastModifiedTime)} />,
    },
  ];
}

interface StatementsTableProps {
  workGroup: string;
  listing: TokenListing<ListedStatement>;
  pageSize: number;
  onPageSize: (size: number) => void;
}

function StatementsTable({ workGroup, listing, pageSize, onPageSize }: StatementsTableProps) {
  const modalRoot = useAreaModalRoot();
  const { failure } = listing;

  let empty = <Box color="inherit">No prepared statements found.</Box>;
  if (failure !== undefined) {
    empty = <AthenaReadFailure failure={failure} things="prepared statements" onRetry={listing.refresh} />;
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <Box color="inherit">No prepared statements found on this page.</Box>
        <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  }

  return (
    <Table
      ariaLabels={{ tableLabel: 'Prepared statements' }}
      items={listing.items ?? []}
      trackBy="StatementName"
      columnDefinitions={columnsOf(workGroup)}
      wrapLines
      loading={listing.loading}
      loadingText="Loading prepared statements…"
      empty={empty}
      header={
        <Header variant="h2">
          Statements in <NameText name={workGroup} />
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
              paginationLabel: 'Pages of prepared statements',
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
          disabled={failure?.kind === 'not-implemented'}
          preferences={{ pageSize }}
          pageSizePreference={{
            title: 'Page size',
            options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} prepared statements` })),
          }}
          onConfirm={({ detail }) => onPageSize(detail.pageSize ?? pageSize)}
        />
      }
    />
  );
}

function ScopedStatements() {
  const follow = useFollow();
  const scope = useWorkGroupScope();
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const workGroup = scope.group?.Name;
  const listing = useStatementListing(workGroup, pageSize);
  const { refresh, failure } = workGroup === undefined ? scope : listing;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Save parameterized SQL in a work group to run it again with other values."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={refresh}
                disabled={failure?.kind === 'not-implemented'}
              />
              <Button
                variant="primary"
                href={newPath(PREPARED_STATEMENTS_PATH, workGroup ?? scope.requested)}
                onFollow={follow}
              >
                Create prepared statement
              </Button>
            </SpaceBetween>
          }
        >
          Prepared statements
        </Header>
      }
    >
      <SpaceBetween size="l">
        <ScopeField scope={scope} />
        {workGroup !== undefined && (
          <StatementsTable workGroup={workGroup} listing={listing} pageSize={pageSize} onPageSize={setPageSize} />
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function PreparedStatementsPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('prepared statements');
  return (
    <AthenaVisit connection={connection}>
      <ScopedStatements />
    </AthenaVisit>
  );
}
