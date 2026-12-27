import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Table from '@cloudscape-design/components/table';

import { ReadFailure, readFailureState } from '../../../../components/failure-states';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import type { ScreenPageProps } from '../../../../screens';
import { STREAMS_TITLE } from '../../entries';
import { useStreamNames } from '../../queries';

const STREAM_LIST = 'delivery stream list';

/** The names the emulator holds, a page at a time. */
export function DeliveryStreamsPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('delivery streams');
  const listing = useStreamNames(connection);
  const { failure } = listing;

  return (
    <Table<string>
      variant="full-page"
      ariaLabels={{ tableLabel: STREAMS_TITLE }}
      items={listing.items ?? []}
      trackBy={(name) => name}
      columnDefinitions={[{ id: 'name', header: 'Name', isRowHeader: true, cell: (name) => <NameText name={name} /> }]}
      wrapLines
      loading={listing.loading}
      loadingText="Loading delivery streams…"
      empty={
        failure === undefined ? (
          'No delivery streams'
        ) : (
          <ReadFailure state={readFailureState(failure, connection, STREAM_LIST)} onRetry={listing.refresh} />
        )
      }
      header={
        <Header
          variant="awsui-h1-sticky"
          actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={listing.refresh} />}
        >
          {STREAMS_TITLE}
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
              paginationLabel: 'Pages of delivery streams',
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
