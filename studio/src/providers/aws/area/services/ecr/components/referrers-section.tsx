import Box from '@cloudscape-design/components/box';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { referrerStatusText } from '../image-format';
import { useReferrers } from '../image-page-queries';
import { imagePath } from '../paths';
import type { Referrer } from '../referrers-api';

function columns(name: string, handleFollow: ReturnType<typeof useFollow>): TableProps.ColumnDefinition<Referrer>[] {
  return [
    {
      id: 'digest',
      header: 'Digest',
      isRowHeader: true,
      cell: ({ digest }) =>
        digest === undefined ? (
          '-'
        ) : (
          <Link href={imagePath(name, digest)} onFollow={handleFollow}>
            <ValueText kind="name" value={digest} />
          </Link>
        ),
    },
    {
      id: 'artifactType',
      header: 'Artifact type',
      cell: ({ artifactType }) => <ValueText kind="name" value={artifactType} none="-" />,
    },
    {
      id: 'mediaType',
      header: 'Media type',
      cell: ({ mediaType }) => <ValueText kind="name" value={mediaType} none="-" />,
    },
    { id: 'size', header: 'Size', cell: ({ size }) => (size === undefined ? '-' : `${size} bytes`) },
    {
      id: 'status',
      header: 'Status',
      cell: ({ status }) => <ValueText kind="fixed" value={referrerStatusText(status)} />,
    },
    {
      id: 'annotations',
      header: 'Annotations',
      cell: ({ annotations }) =>
        annotations.length === 0 ? (
          '-'
        ) : (
          <SpaceBetween size="xxxs">
            {annotations.map(({ key, value }) => (
              <div key={key}>
                <ValueText kind="name" value={key} />: <ValueText kind="text" value={value} />
              </div>
            ))}
          </SpaceBetween>
        ),
    },
  ];
}

export function ReferrersSection({
  connection,
  name,
  digest,
}: {
  connection: AreaConnection;
  name: string;
  digest: string;
}) {
  const listing = useReferrers(connection.engineOrigin, name, digest);
  const handleFollow = useFollow();
  const failure = listing.failure && readFailureState(listing.failure, connection, 'referrers');
  const failureText = failure?.firstText;
  const [announcement, announce] = useAnnouncer();

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  return (
    <>
      <Table
        header={<Header variant="h2">Referrers</Header>}
        ariaLabels={{ tableLabel: 'Referrers' }}
        columnDefinitions={columns(name, handleFollow)}
        items={listing.items ?? []}
        wrapLines
        loading={listing.loading}
        loadingText="Loading referrers"
        empty={
          failure ? (
            <ReadFailure state={failure} onRetry={listing.refresh} />
          ) : (
            <Box textAlign="center" variant="strong">
              {listing.pastEnd ? 'No more referrers' : 'No referrers'}
            </Box>
          )
        }
        pagination={
          (listing.pagesCount > 1 || listing.openEnd) && (
            <Pagination
              currentPageIndex={listing.currentPage}
              pagesCount={listing.pagesCount}
              openEnd={listing.openEnd}
              disabled={listing.loading}
              onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
              ariaLabels={{
                nextPageLabel: 'Next referrers page',
                previousPageLabel: 'Previous referrers page',
                pageLabel: (index) => `Referrers page ${index}`,
              }}
            />
          )
        }
      />
      {announcement}
    </>
  );
}
