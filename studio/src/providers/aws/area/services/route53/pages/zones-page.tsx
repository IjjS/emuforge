import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { usePageHelp } from '../../../components/page-help';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { DeleteZoneDialog } from '../components/delete-zone-dialog';
import { commentText, recordCountText, typeText } from '../format';
import { CREATE_ZONE_PATH, zonePath } from '../paths';
import { useHostedZoneListing } from '../queries';
import type { HostedZoneRow } from '../zones-api';

export function ZonesPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('hosted zones');
  const follow = useFollow();
  const openHelp = usePageHelp();
  const flash = usePageFlash();
  const listing = useHostedZoneListing(connection.engineOrigin);
  const [selectedId, setSelectedId] = useState<string>();
  const [deleting, setDeleting] = useState<HostedZoneRow>();
  const selected = listing.items?.find(({ id }) => id === selectedId);
  const failure =
    listing.failure === undefined ? undefined : readFailureState(listing.failure, connection, 'hosted zone list');

  function handleRefresh() {
    setSelectedId(undefined);
    listing.refresh();
  }

  function handleGone() {
    setDeleting(undefined);
    handleRefresh();
  }

  function handleDeleted(name: string) {
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Hosted zone <ValueText kind="name" value={name} /> deleted.
          </>
        ),
      },
    ]);
    handleGone();
  }

  const columns: TableProps.ColumnDefinition<HostedZoneRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      // Allow for 24 wide glyphs and Cloudscape's 20px padding on each side.
      minWidth: 'calc(24em + 40px)',
      cell: ({ id, name }) => (
        <Link href={zonePath(id)} onFollow={follow}>
          <ValueText kind="name" value={name} />
        </Link>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      cell: (zone) => <ValueText kind="fixed" value={typeText(zone.private)} />,
    },
    {
      id: 'records',
      header: 'Records',
      cell: ({ recordCount }) => <ValueText kind="fixed" value={recordCountText(recordCount)} />,
    },
    {
      id: 'comment',
      header: 'Comment',
      minWidth: '16ch',
      cell: ({ comment }) => <ValueText kind="text" value={commentText(comment)} />,
    },
    {
      id: 'id',
      header: 'Hosted zone ID',
      minWidth: '17ch',
      cell: ({ id }) => <ValueText kind="name" value={id} />,
    },
  ];

  return (
    <>
      <Table<HostedZoneRow>
        variant="full-page"
        items={listing.items ?? []}
        trackBy="id"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedId(detail.selectedItems[0]?.id)}
        ariaLabels={{
          selectionGroupLabel: 'Hosted zone selection',
          itemSelectionLabel: (_, { id, name }) => `Select ${name} (${id})`,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.loading}
        loadingText="Loading hosted zones"
        empty={
          <Box color="inherit" textAlign="center">
            {failure !== undefined ? (
              <SpaceBetween size="s">
                <div role="alert">
                  <StatusIndicator type={failure.type}>{failure.first}</StatusIndicator>
                  {failure.detail !== undefined && (
                    <Box variant="p" color="inherit">
                      {failure.detail}
                    </Box>
                  )}
                </div>
                {failure.recovery && (
                  <Link href="/" onFollow={follow}>
                    Connection status
                  </Link>
                )}
                <Button onClick={handleRefresh}>Try again</Button>
              </SpaceBetween>
            ) : listing.pastEnd ? (
              <Box variant="strong" color="inherit">
                No more hosted zones
              </Box>
            ) : (
              <SpaceBetween size="s">
                <div>
                  <Box variant="strong" color="inherit">
                    No hosted zones
                  </Box>
                  <Box color="inherit">The emulator holds no hosted zones.</Box>
                </div>
                <Button href={CREATE_ZONE_PATH} onFollow={follow}>
                  Create hosted zone
                </Button>
              </SpaceBetween>
            )}
          </Box>
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description="Each hosted zone holds the DNS records of one domain name."
            info={
              <Link variant="info" ariaLabel="Info" onFollow={() => openHelp()}>
                Info
              </Link>
            }
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={handleRefresh} />
                <Button disabled={selected === undefined} onClick={() => setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" href={CREATE_ZONE_PATH} onFollow={follow}>
                  Create hosted zone
                </Button>
              </SpaceBetween>
            }
          >
            Hosted zones
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            onChange={({ detail }) => {
              setSelectedId(undefined);
              listing.goToPage(detail.currentPageIndex);
            }}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
          />
        }
      />
      {deleting !== undefined && (
        <DeleteZoneDialog
          id={deleting.id}
          name={deleting.name}
          connection={connection}
          onDeleted={handleDeleted}
          onGone={handleGone}
          onDismiss={() => setDeleting(undefined)}
        />
      )}
    </>
  );
}
