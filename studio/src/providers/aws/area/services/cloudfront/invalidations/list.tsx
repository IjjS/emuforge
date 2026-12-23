import type { InvalidationSummary } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import type { DistributionRead } from '../api';
import { CloudFrontReadFailure } from '../list/read-failure';
import { createInvalidationPath, invalidationPath } from '../paths';
import { useDistribution } from '../queries';
import { BatchHeader, MissingDistribution, ParentReadState, SpecializedDistributionNotice } from './batch-layout';
import { useInvalidationListing } from './queries';

function BatchLink({ id, batch }: { id: string; batch: string | undefined }) {
  const follow = useFollow();
  return batch ? (
    <Link href={invalidationPath(id, batch)} onFollow={follow}>
      <NameText name={batch} />
    </Link>
  ) : (
    '-'
  );
}

function BatchTable({
  id,
  listing,
  connection,
}: {
  id: string;
  listing: ReturnType<typeof useInvalidationListing>;
  connection: AreaConnection;
}) {
  const columns: TableProps.ColumnDefinition<InvalidationSummary>[] = [
    {
      id: 'id',
      header: 'ID',
      isRowHeader: true,
      // Allow for uppercase letters wider than a digit in a 26-character batch ID.
      minWidth: 'calc(32ch + 32px)',
      cell: ({ Id }) => <BatchLink id={id} batch={Id} />,
    },
    {
      id: 'created',
      header: 'Created',
      // Fit a full date with September, a two-digit day and the UTC offset.
      minWidth: 'calc(40ch + 32px)',
      cell: ({ CreateTime }) => <ValueText kind="fixed" value={creationDateText(CreateTime)} />,
    },
    {
      id: 'status',
      header: 'Status',
      cell: ({ Status }) => <ValueText kind="fixed" value={Status} none="-" />,
    },
  ];

  return (
    <Table
      variant="container"
      ariaLabels={{ tableLabel: 'Invalidations' }}
      items={listing.items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading invalidations…"
      empty={
        listing.failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd ? 'No invalidations on this page.' : 'No invalidations for this distribution.'}
          </Box>
        ) : (
          <CloudFrontReadFailure
            failure={listing.failure}
            connection={connection}
            resource="invalidations"
            onRetry={listing.refresh}
          />
        )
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

function LoadedListView({
  id,
  connection,
  endpoint,
  distribution,
  onRefresh,
}: {
  id: string;
  connection: AreaConnection;
  endpoint: string;
  distribution: Extract<DistributionRead, { found: true }>;
  onRefresh: () => void;
}) {
  const follow = useFollow();
  const listing = useInvalidationListing(endpoint, id);
  return (
    <ContentLayout
      header={
        <BatchHeader
          title="Invalidations"
          id={listing.parentMissing ? undefined : id}
          onRefresh={onRefresh}
          refreshDisabled={listing.failure?.kind === 'not-implemented'}
          action={
            distribution.standard && (
              <Button href={createInvalidationPath(id)} onFollow={follow} variant="primary">
                Create invalidation
              </Button>
            )
          }
        />
      }
    >
      {listing.parentMissing ? (
        <MissingDistribution id={id} />
      ) : (
        <SpaceBetween size="l">
          {!distribution.standard && (
            <SpecializedDistributionNotice config={distribution.distribution.DistributionConfig} />
          )}
          <BatchTable id={id} listing={listing} connection={connection} />
        </SpaceBetween>
      )}
    </ContentLayout>
  );
}

function ListView({ id, connection }: { id: string; connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const parent = useDistribution(endpoint, id);
  if (parent.value?.found && endpoint !== undefined) {
    return (
      <LoadedListView
        id={id}
        connection={connection}
        endpoint={endpoint}
        distribution={parent.value}
        onRefresh={parent.refresh}
      />
    );
  }
  return (
    <ContentLayout
      header={
        <BatchHeader
          title="Invalidations"
          id={parent.value?.found === false ? undefined : id}
          onRefresh={parent.refresh}
          refreshDisabled={parent.failure?.kind === 'not-implemented'}
        />
      }
    >
      <ParentReadState read={parent} id={id} connection={connection} />
    </ContentLayout>
  );
}

export function InvalidationsPage({ params, connection }: ScreenPageProps) {
  useShowsResources('invalidations');
  const id = params.id ?? '';
  return <ListView key={JSON.stringify([id, connection.engineOrigin])} id={id} connection={connection} />;
}
