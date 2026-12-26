import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { creationDateText } from '../../../../components/format-date';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import {
  acmeEndpointPath,
  ACME_ENDPOINTS_TITLE,
  CREATE_ACME_ENDPOINT_PATH,
  CREATE_ACME_ENDPOINT_TITLE,
} from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import type { EndpointRow } from './api';
import { useEndpointListing } from './queries';

function EndpointLink({ arn }: { arn: string | undefined }) {
  const follow = useFollow();
  return arn ? (
    <Link href={acmeEndpointPath(arn)} onFollow={follow}>
      <ValueText kind="address" value={arn} />
    </Link>
  ) : (
    '-'
  );
}

const STATUS_TYPES: ReadonlyMap<string, StatusIndicatorProps.Type> = new Map([
  ['ACTIVE', 'success'],
  ['CREATING', 'in-progress'],
  ['DELETING', 'in-progress'],
  ['FAILED', 'error'],
]);

/** The status as returned. One this page does not know claims neither success nor failure. */
function EndpointStatus({ status }: { status: string | undefined }) {
  return status ? (
    <StatusIndicator type={STATUS_TYPES.get(status) ?? 'info'}>
      <ValueText kind="fixed" value={status} />
    </StatusIndicator>
  ) : (
    '-'
  );
}

const columns: TableProps.ColumnDefinition<EndpointRow>[] = [
  { id: 'arn', header: 'ARN', isRowHeader: true, minWidth: '40ch', cell: ({ arn }) => <EndpointLink arn={arn} /> },
  { id: 'status', header: 'Status', minWidth: '18ch', cell: ({ status }) => <EndpointStatus status={status} /> },
  {
    id: 'url',
    header: 'Endpoint URL',
    minWidth: '40ch',
    cell: ({ url }) => <ValueText kind="address" value={url} none="-" />,
  },
  {
    id: 'created',
    header: 'Created',
    cell: ({ created }) => <ValueText kind="fixed" value={creationDateText(created)} />,
  },
];

export function AcmeEndpointsPage({ connection }: ScreenPageProps) {
  useShowsResources('ACME endpoints');
  const follow = useFollow();
  const listing = useEndpointListing(connection.engineOrigin);
  const { failure } = listing;

  return (
    <Table
      variant="full-page"
      ariaLabels={{ tableLabel: ACME_ENDPOINTS_TITLE }}
      items={listing.items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading ACME endpoints…"
      empty={
        failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd ? 'No ACME endpoints on this page.' : 'No ACME endpoints in your local emulator.'}
          </Box>
        ) : (
          <AcmReadFailure
            failure={failure}
            connection={connection}
            resource="ACME endpoints"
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
                disabled={failure?.kind === 'not-implemented'}
              />
              <Button variant="primary" href={CREATE_ACME_ENDPOINT_PATH} onFollow={follow}>
                {CREATE_ACME_ENDPOINT_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {ACME_ENDPOINTS_TITLE}
        </Header>
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? (
          <TokenPagination listing={listing} of="ACME endpoints" />
        ) : undefined
      }
    />
  );
}
