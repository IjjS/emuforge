import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import CollectionPreferences from '@cloudscape-design/components/collection-preferences';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { useAreaModalRoot } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import {
  clusterPath,
  CLUSTERS_TITLE,
  CREATE_CLUSTER_PATH,
  CREATE_CLUSTER_TITLE,
  REGISTER_CLUSTER_PATH,
  REGISTER_CLUSTER_TITLE,
} from '../contracts';
import { useClusterListing } from '../queries';
import { LIST_PAGE_SIZE } from '../requests/client';
import { EksReadFailure } from '../requests/read-failure';

const PAGE_SIZES = [4, 10, LIST_PAGE_SIZE, 50];

export function ClustersPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('clusters');
  const follow = useFollow();
  const modalRoot = useAreaModalRoot();
  const [pageSize, setPageSize] = useState(LIST_PAGE_SIZE);
  const listing = useClusterListing(connection.engineOrigin, pageSize);
  const { failure } = listing;

  // The list returns names alone. A cluster's status and kind are on its own page.
  const columns: TableProps.ColumnDefinition<string>[] = [
    {
      id: 'name',
      header: 'Cluster name',
      isRowHeader: true,
      cell: (name) => (
        <Link href={clusterPath(name)} onFollow={follow}>
          <NameText name={name} />
        </Link>
      ),
    },
  ];

  const empty = listing.pastEnd ? (
    <SpaceBetween size="xs" alignItems="center">
      <strong>No clusters on this page</strong>
      <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
    </SpaceBetween>
  ) : (
    <SpaceBetween size="xs" alignItems="center">
      <strong>No clusters</strong>
      <Box color="inherit">Create a cluster or register one to see it here.</Box>
    </SpaceBetween>
  );

  return (
    <Table
      variant="full-page"
      ariaLabels={{ tableLabel: CLUSTERS_TITLE }}
      items={listing.items ?? []}
      trackBy={(name) => name}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading clusters"
      empty={
        failure === undefined ? (
          empty
        ) : (
          <EksReadFailure failure={failure} connection={connection} resource="cluster list" onRetry={listing.refresh} />
        )
      }
      header={
        <Header
          variant="awsui-h1-sticky"
          description="Includes registered clusters."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={listing.refreshFromStart}
                disabled={failure?.kind === 'not-implemented'}
              />
              <Button href={REGISTER_CLUSTER_PATH} onFollow={follow}>
                {REGISTER_CLUSTER_TITLE}
              </Button>
              <Button variant="primary" href={CREATE_CLUSTER_PATH} onFollow={follow}>
                {CREATE_CLUSTER_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {CLUSTERS_TITLE}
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
              paginationLabel: 'Pages of clusters',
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
            options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} clusters` })),
          }}
          onConfirm={({ detail }) => setPageSize(detail.pageSize ?? pageSize)}
        />
      }
    />
  );
}
