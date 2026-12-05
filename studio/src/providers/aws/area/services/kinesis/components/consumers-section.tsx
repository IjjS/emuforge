import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { useFollow } from '../../../components/use-follow';
import type { TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ConsumerRow } from '../consumer-api';
import { isActive, isReady } from '../format';
import { consumerPath, registerConsumerPath } from '../paths';
import { ConsumerStatus } from './consumer-status';
import { DeregisterConsumerDialog } from './deregister-consumer-dialog';
import { CONSUMERS_SECTION_ID, StreamReadFailure } from './stream-details';

interface ConsumersSectionProps {
  connection: AreaConnection;
  streamName: string;
  status: string | undefined;
  listing: TokenListing<ConsumerRow>;
  onDeregistered: (name: string) => void;
}

// Cloudscape's Header creates the h2 without forwarding focus or fragment attributes to it.
function setConsumersHeading(title: HTMLSpanElement | null) {
  const heading = title?.closest('h2');
  if (heading == null) return;
  heading.id = CONSUMERS_SECTION_ID;
  heading.tabIndex = -1;
}

const REGISTER_UNAVAILABLE = 'Consumers can be registered only while the stream is active.';

export function ConsumersSection({ connection, streamName, status, listing, onDeregistered }: ConsumersSectionProps) {
  const follow = useFollow();
  const ready = isReady(status);
  const active = isActive(status);
  const [selectedArn, setSelectedArn] = useState<string>();
  const [confirming, setConfirming] = useState<ConsumerRow>();
  const items = ready ? listing.items : undefined;
  const selected = items?.find(({ arn }) => arn === selectedArn);
  const register = (
    <Button
      href={registerConsumerPath(streamName)}
      onFollow={follow}
      disabled={!active}
      disabledReason={active ? undefined : REGISTER_UNAVAILABLE}
    >
      Register consumer
    </Button>
  );
  const columns: TableProps.ColumnDefinition<ConsumerRow>[] = [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '28ch',
      cell: ({ name }) => (
        <Link href={consumerPath(streamName, name)} onFollow={follow}>
          <ValueText kind="name" value={name} />
        </Link>
      ),
    },
    { id: 'status', header: 'Status', minWidth: 128, cell: ({ status }) => <ConsumerStatus status={status} /> },
    {
      id: 'registered',
      header: 'Registered',
      cell: ({ registeredAt }) => <ValueText kind="fixed" value={creationDateText(registeredAt)} />,
    },
  ];

  let empty;
  if (!ready) {
    empty = <Box textAlign="center">Consumers are read once the stream is active.</Box>;
  } else if (listing.failure !== undefined) {
    empty = (
      <StreamReadFailure
        failure={listing.failure}
        connection={connection}
        resource="consumers"
        onRetry={listing.refresh}
      />
    );
  } else {
    empty = (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="s">
          <Box variant="strong">{listing.pastEnd ? 'No more consumers' : 'No consumers'}</Box>
          {!listing.pastEnd && register}
        </SpaceBetween>
      </Box>
    );
  }

  return (
    <>
      <Table
        header={
          <Header
            variant="h2"
            counter={items === undefined ? undefined : `(${String(items.length)})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={selected === undefined} onClick={() => setConfirming(selected)}>
                  Deregister
                </Button>
                {register}
              </SpaceBetween>
            }
          >
            <span ref={setConsumersHeading}>Consumers</span>
          </Header>
        }
        items={items ?? []}
        trackBy="arn"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => setSelectedArn(detail.selectedItems[0]?.arn)}
        ariaLabels={{
          tableLabel: 'Consumers',
          selectionGroupLabel: 'Consumer selection',
          itemSelectionLabel: (_, { name }) => `Select ${name}`,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={ready && listing.loading}
        loadingText="Loading consumers"
        empty={empty}
        pagination={
          ready && (
            <Pagination
              currentPageIndex={listing.currentPage}
              pagesCount={listing.pagesCount}
              openEnd={listing.openEnd}
              onChange={({ detail }) => {
                setSelectedArn(undefined);
                listing.goToPage(detail.currentPageIndex);
              }}
              ariaLabels={{
                nextPageLabel: 'Next page',
                previousPageLabel: 'Previous page',
                pageLabel: (page) => `Page ${String(page)}`,
              }}
            />
          )
        }
      />
      {confirming !== undefined && (
        <DeregisterConsumerDialog
          streamName={streamName}
          consumerName={confirming.name}
          consumerArn={confirming.arn}
          connection={connection}
          onDismiss={() => setConfirming(undefined)}
          onDeregistered={(name) => {
            setConfirming(undefined);
            setSelectedArn(undefined);
            onDeregistered(name);
          }}
        />
      )}
    </>
  );
}
