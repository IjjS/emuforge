import type { DistributionSummary } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { CREATE_DISTRIBUTION_PATH, distributionPath, DISTRIBUTIONS_TITLE } from '../paths';
import { useDistributionListing } from '../queries';
import { CloudFrontReadFailure } from './read-failure';

// Leave room for 24-character names and the table cell padding.
const NAME_COLUMN_MIN_WIDTH = 'calc(28ch + 32px)';

function DistributionLink({ id }: { id: string | undefined }) {
  const follow = useFollow();
  return id ? (
    <Link href={distributionPath(id)} onFollow={follow}>
      <NameText name={id} />
    </Link>
  ) : (
    '-'
  );
}

const columns: TableProps.ColumnDefinition<DistributionSummary>[] = [
  {
    id: 'id',
    header: 'ID',
    isRowHeader: true,
    minWidth: NAME_COLUMN_MIN_WIDTH,
    cell: ({ Id }) => <DistributionLink id={Id} />,
  },
  {
    id: 'domain',
    header: 'Domain name',
    minWidth: NAME_COLUMN_MIN_WIDTH,
    cell: ({ DomainName }) => <ValueText kind="name" value={DomainName} none="-" />,
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ Status }) => <ValueText kind="fixed" value={Status} none="-" />,
  },
  {
    id: 'enabled',
    header: 'Enabled state',
    cell: ({ Enabled }) => (Enabled === undefined ? '-' : Enabled ? 'Enabled' : 'Disabled'),
  },
  {
    id: 'comment',
    header: 'Comment',
    cell: ({ Comment }) => <ValueText kind="text" value={Comment} none="-" />,
  },
  {
    id: 'origins',
    header: 'Origins',
    minWidth: NAME_COLUMN_MIN_WIDTH,
    cell: ({ Origins }) =>
      Origins?.Items?.length
        ? Origins.Items.map(({ DomainName }, index) => (
            <div key={index}>
              <ValueText kind="name" value={DomainName} none="-" />
            </div>
          ))
        : '-',
  },
  {
    id: 'modified',
    header: 'Last modified',
    cell: ({ LastModifiedTime }) => <ValueText kind="fixed" value={creationDateText(LastModifiedTime)} />,
  },
];

export function DistributionsPage({ connection }: ScreenPageProps) {
  useShowsResources('distributions');
  const follow = useFollow();
  const listing = useDistributionListing(connection.engineOrigin);

  return (
    <Table
      variant="full-page"
      items={listing.items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading distributions…"
      empty={
        listing.failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd ? 'No distributions on this page.' : 'No distributions in your local emulator.'}
          </Box>
        ) : (
          <CloudFrontReadFailure
            failure={listing.failure}
            connection={connection}
            resource="distributions"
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
              <Button href={CREATE_DISTRIBUTION_PATH} onFollow={follow} variant="primary">
                Create distribution
              </Button>
            </SpaceBetween>
          }
        >
          {DISTRIBUTIONS_TITLE}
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
