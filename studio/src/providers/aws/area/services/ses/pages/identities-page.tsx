import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { EmailIdentityRow } from '../api';
import { IdentityBoolean } from '../components/identity-boolean';
import { IdentityReadFailure } from '../components/identity-read-failure';
import { CREATE_IDENTITY_PATH, identityPath } from '../paths';
import { useEmailIdentityListing } from '../queries';

export function IdentitiesPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('email identities');
  const follow = useFollow();
  const listing = useEmailIdentityListing(connection.engineOrigin);
  const columns: TableProps.ColumnDefinition<EmailIdentityRow>[] = [
    {
      id: 'identity',
      header: 'Identity',
      isRowHeader: true,
      minWidth: '24ch',
      cell: ({ IdentityName }) => (
        <Link href={identityPath(IdentityName)} onFollow={follow}>
          <NameText name={IdentityName} />
        </Link>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      cell: ({ IdentityType }) => <ValueText kind="fixed" value={IdentityType} none="-" />,
    },
    {
      id: 'verification-status',
      header: 'Verification status',
      cell: ({ VerificationStatus }) => <ValueText kind="fixed" value={VerificationStatus} none="-" />,
    },
    {
      id: 'sending-enabled',
      header: 'Sending enabled',
      cell: ({ SendingEnabled }) => <IdentityBoolean value={SendingEnabled} />,
    },
  ];

  return (
    <Table
      variant="full-page"
      items={listing.items ?? []}
      trackBy="IdentityName"
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading email identities"
      empty={
        listing.failure !== undefined ? (
          <IdentityReadFailure
            failure={listing.failure}
            connection={connection}
            resource="email identities"
            onRetry={listing.refresh}
          />
        ) : (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd ? (
              <SpaceBetween size="s">
                <Box variant="strong">No more email identities</Box>
                <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
              </SpaceBetween>
            ) : (
              <>
                <Box variant="strong">No email identities</Box>
                <Box>Create an identity to start testing a sender.</Box>
              </>
            )}
          </Box>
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
              <Button variant="primary" href={CREATE_IDENTITY_PATH} onFollow={follow}>
                Create email identity
              </Button>
            </SpaceBetween>
          }
        >
          Email identities
        </Header>
      }
      pagination={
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
      }
    />
  );
}
