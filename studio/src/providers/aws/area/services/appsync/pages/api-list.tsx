import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import type { ListedGraphqlApi } from '../api';
import { AppSyncReadFailure } from '../components/read-failure';
import { ApiName, ReadValue } from '../components/read-value';
import { CREATE_API_PATH, CREATE_API_TITLE, GRAPHQL_APIS_TITLE, graphqlApiPath } from '../paths';
import { useGraphqlApiListing } from '../queries';

export function ApiListPage({ connection }: ScreenPageProps) {
  useShowsResources(GRAPHQL_APIS_TITLE);
  const follow = useFollow();
  const listing = useGraphqlApiListing(connection.engineOrigin);
  const columns: TableProps.ColumnDefinition<ListedGraphqlApi>[] = [
    {
      id: 'name',
      header: 'API name',
      isRowHeader: true,
      minWidth: '26ch',
      cell: ({ name, apiId }) => (
        <Link href={graphqlApiPath(apiId)} onFollow={follow}>
          <ApiName name={name} />
        </Link>
      ),
    },
    {
      id: 'id',
      header: 'API ID',
      minWidth: '28ch',
      cell: ({ apiId }) => <ReadValue value={apiId} kind="name" />,
    },
    { id: 'type', header: 'Type', cell: ({ apiType }) => <ReadValue value={apiType} /> },
    { id: 'visibility', header: 'Visibility', cell: ({ visibility }) => <ReadValue value={visibility} /> },
    {
      id: 'authentication',
      header: 'Primary authorization',
      cell: ({ authenticationType }) => <ReadValue value={authenticationType} />,
    },
  ];

  return (
    <Table
      variant="full-page"
      items={listing.items ?? []}
      trackBy="apiId"
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading GraphQL APIs"
      empty={
        listing.failure ? (
          <AppSyncReadFailure
            failure={listing.failure}
            connection={connection}
            resource="GraphQL API list"
            onRetry={listing.refresh}
          />
        ) : (
          <SpaceBetween size="xs" alignItems="center">
            {listing.pastEnd ? (
              <>
                <strong>No GraphQL APIs on this page</strong>
                <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
              </>
            ) : (
              <>
                <strong>No GraphQL APIs</strong>
                <Box>Create a GraphQL API to see it here.</Box>
              </>
            )}
          </SpaceBetween>
        )
      }
      header={
        <Header
          variant="awsui-h1-sticky"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={listing.refreshFromStart}
                disabled={listing.failure?.kind === 'not-implemented'}
              />
              <Button variant="primary" href={CREATE_API_PATH} onFollow={follow}>
                {CREATE_API_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {GRAPHQL_APIS_TITLE}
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
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
          />
        ) : undefined
      }
    />
  );
}
