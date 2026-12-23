import type { InvalidationSummary } from '@aws-sdk/client-cloudfront';
import Alert from '@cloudscape-design/components/alert';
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
import { MANAGE_WITH_API } from '../detail/messages';
import { CloudFrontReadFailure } from '../list/read-failure';
import { createInvalidationPath, invalidationPath } from '../paths';
import { useDistribution } from '../queries';
import { BatchHeader, MissingDistribution, ParentReadState } from './batch-layout';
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

function BatchTable({ id, endpoint, connection }: { id: string; endpoint: string; connection: AreaConnection }) {
  const listing = useInvalidationListing(endpoint, id);
  if (listing.parentMissing) return <MissingDistribution id={id} />;

  const columns: TableProps.ColumnDefinition<InvalidationSummary>[] = [
    { id: 'id', header: 'ID', isRowHeader: true, cell: ({ Id }) => <BatchLink id={id} batch={Id} /> },
    {
      id: 'created',
      header: 'Created',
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

function ListView({ id, connection }: { id: string; connection: AreaConnection }) {
  const follow = useFollow();
  const endpoint = connection.engineOrigin;
  const parent = useDistribution(endpoint, id);
  return (
    <ContentLayout
      header={
        <BatchHeader
          title="Invalidations"
          id={id}
          onRefresh={parent.refresh}
          refreshDisabled={parent.failure?.kind === 'not-implemented'}
          action={
            parent.value?.found &&
            parent.value.standard && (
              <Button href={createInvalidationPath(id)} onFollow={follow} variant="primary">
                Create invalidation
              </Button>
            )
          }
        />
      }
    >
      {parent.value?.found && endpoint !== undefined ? (
        <SpaceBetween size="l">
          {!parent.value.standard && <Alert type="info">{MANAGE_WITH_API}</Alert>}
          <BatchTable id={id} endpoint={endpoint} connection={connection} />
        </SpaceBetween>
      ) : (
        <ParentReadState read={parent} id={id} connection={connection} />
      )}
    </ContentLayout>
  );
}

export function InvalidationsPage({ params, connection }: ScreenPageProps) {
  useShowsResources('invalidations');
  const id = params.id ?? '';
  return <ListView key={JSON.stringify([id, connection.engineOrigin])} id={id} connection={connection} />;
}
