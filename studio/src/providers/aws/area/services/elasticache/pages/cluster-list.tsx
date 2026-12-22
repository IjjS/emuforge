import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Pagination from '@cloudscape-design/components/pagination';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import type { ScreenPageProps } from '../../../screens';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { CacheCluster } from '../api';
import { ClusterReadEmpty, ClusterReadFailure } from '../components/read-failure';
import { ReadStatus, ReadValue } from '../components/read-value';
import { CREATE_CLUSTER_PATH, CREATE_CLUSTER_TITLE, clusterPath } from '../paths';
import { useClusterListing } from '../queries';

export function ClusterListPage({ connection }: ScreenPageProps) {
  useShowsResources('cache clusters');
  const follow = useFollow();
  const listing = useClusterListing(connection.engineOrigin);
  const columns: TableProps.ColumnDefinition<CacheCluster>[] = [
    {
      id: 'cluster-id',
      header: 'Cluster ID',
      isRowHeader: true,
      minWidth: '26ch',
      cell: ({ CacheClusterId }) => (
        <Link href={clusterPath(CacheClusterId)} onFollow={follow}>
          <span style={CacheClusterId.length <= 24 ? { display: 'inline-block', minWidth: 'max-content' } : undefined}>
            <NameText name={CacheClusterId} />
          </span>
        </Link>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      minWidth: '16ch',
      cell: ({ CacheClusterStatus }) => <ReadStatus value={CacheClusterStatus} />,
    },
    { id: 'engine', header: 'Engine', cell: ({ Engine }) => <ReadValue value={Engine} /> },
    { id: 'version', header: 'Engine version', cell: ({ EngineVersion }) => <ReadValue value={EngineVersion} /> },
    { id: 'type', header: 'Node type', cell: ({ CacheNodeType }) => <ReadValue value={CacheNodeType} /> },
    { id: 'count', header: 'Nodes', cell: ({ NumCacheNodes }) => <ReadValue value={NumCacheNodes} /> },
    {
      id: 'group',
      header: 'Replication group',
      cell: ({ ReplicationGroupId }) => <NameText name={ReplicationGroupId} none="-" />,
    },
  ];

  return (
    <Table
      variant="full-page"
      items={listing.items ?? []}
      trackBy="CacheClusterId"
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading cache clusters"
      empty={
        listing.failure === undefined ? (
          <Box textAlign="center">
            {listing.pastEnd ? (
              <ClusterReadEmpty title="No cache clusters on this page">
                <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
              </ClusterReadEmpty>
            ) : (
              <ClusterReadEmpty title="No cache clusters">
                <Box>Create a cache cluster to see its nodes and settings here.</Box>
              </ClusterReadEmpty>
            )}
          </Box>
        ) : (
          <ClusterReadFailure
            failure={listing.failure}
            connection={connection}
            resource="cache clusters"
            title="Could not load cache clusters."
            onRetry={listing.refresh}
          />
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
              <Button variant="primary" href={CREATE_CLUSTER_PATH} onFollow={follow}>
                {CREATE_CLUSTER_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          Cache clusters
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
