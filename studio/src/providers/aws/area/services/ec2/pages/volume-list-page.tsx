import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useState } from 'react';

import { readFailureState } from '../../../components/failure-states';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead, unavailableReason } from '../components/ec2-read-unavailable';
import { volumeOutage } from '../components/volume-outage';
import { VolumeOutage } from '../components/volume-read-failure';
import { NONE } from '../format';
import type { Volume } from '../volume-api';
import { CREATE_VOLUME_PATH, VOLUMES_WORD, volumeHref, volumeSizeText } from '../volume-format';
import { useVolumeListing } from '../volume-queries';

const LIST = 'volume list';

function VolumeListing({
  connection,
  endpoint,
}: Pick<ScreenPageProps, 'connection'> & { endpoint: string | undefined }) {
  const handleFollow = useFollow();
  const [generation, setGeneration] = useState(0);
  const listing = useVolumeListing(endpoint, generation);
  const outage = volumeOutage(connection, LIST);
  const unavailable = unavailableRead(listing.failure);
  // Without an endpoint the listing waits for one. During an outage none is coming, so nothing is loading.
  const loading = listing.loading && outage === undefined;

  let empty;
  if (outage !== undefined) {
    empty = <VolumeOutage state={outage} />;
  } else if (listing.failure !== undefined) {
    empty = (
      <Ec2ReadFailure
        failure={listing.failure}
        state={readFailureState(listing.failure, connection, LIST)}
        onRetry={listing.refresh}
      />
    );
  } else {
    empty = (
      <Box textAlign="center" variant="strong">
        {listing.pastEnd ? 'No more volumes' : 'No volumes'}
      </Box>
    );
  }

  return (
    <Table<Volume>
      variant="full-page"
      trackBy="id"
      items={listing.items ?? []}
      wrapLines
      columnDefinitions={[
        {
          id: 'volume-id',
          header: 'Volume ID',
          isRowHeader: true,
          minWidth: '24ch',
          cell: ({ id }) => (
            <Link href={volumeHref(id)} onFollow={handleFollow}>
              <ValueText kind="name" value={id} />
            </Link>
          ),
        },
        { id: 'state', header: 'State', cell: ({ state }) => <ValueText kind="fixed" value={state} none={NONE} /> },
        {
          id: 'size',
          header: 'Size',
          cell: ({ size }) => <ValueText kind="fixed" value={volumeSizeText(size)} none={NONE} />,
        },
        { id: 'type', header: 'Type', cell: ({ type }) => <ValueText kind="fixed" value={type} none={NONE} /> },
        {
          id: 'zone',
          header: 'Availability Zone',
          cell: ({ zone }) => <ValueText kind="fixed" value={zone} none={NONE} />,
        },
      ]}
      loading={loading}
      loadingText="Loading volumes"
      empty={empty}
      header={
        <Header
          variant="awsui-h1-sticky"
          description="Find storage by volume ID and see where it is attached."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                loading={loading}
                disabled={outage !== undefined || unavailable !== undefined}
                {...(unavailable !== undefined && { disabledReason: unavailableReason(unavailable) })}
                onClick={() => setGeneration((current) => current + 1)}
              />
              <Button variant="primary" href={CREATE_VOLUME_PATH} onFollow={handleFollow}>
                Create volume
              </Button>
            </SpaceBetween>
          }
        >
          Volumes
        </Header>
      }
      pagination={
        <Pagination
          currentPageIndex={listing.currentPage}
          pagesCount={listing.pagesCount}
          openEnd={listing.openEnd}
          disabled={loading || outage !== undefined || unavailable !== undefined}
          ariaLabels={{
            nextPageLabel: 'Next page',
            previousPageLabel: 'Previous page',
            pageLabel: (page) => `Page ${String(page)}`,
          }}
          onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
        />
      }
    />
  );
}

export function VolumeListPage({ connection }: ScreenPageProps) {
  useShowsResources(VOLUMES_WORD);
  // Losing the connection ends the listing with its page and tokens, even when the engine origin stays the same.
  const endpoint = volumeOutage(connection, LIST) === undefined ? connection.engineOrigin : undefined;
  return <VolumeListing key={endpoint} connection={connection} endpoint={endpoint} />;
}
