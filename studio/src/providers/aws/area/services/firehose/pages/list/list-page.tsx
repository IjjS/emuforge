import type { DeliveryStreamType } from '@aws-sdk/client-firehose';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import CollectionPreferences from '@cloudscape-design/components/collection-preferences';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useRef, useState } from 'react';

import { useAreaModalRoot } from '../../../../components/area-modal';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import { STREAMS_TITLE } from '../../entries';
import { CREATE_STREAM_PATH, CREATE_STREAM_TITLE } from '../../paths';
import { useStream, useStreamListing, type FirehoseRead, type StreamRow } from '../../queries';
import { SOURCE_TYPES, streamSummary, type StreamSummary } from '../../requests/readings';
import { STREAM_PAGE_SIZE, type StreamRead } from '../../requests/streams';
import { destinationLabel, sourceLabel } from './labels';
import { useListOutcome } from './outcomes';
import { FirehoseReadFailure, RowReadFailure } from './read-failure';
import { StatusText } from './status-text';
import { StreamLink } from './stream-link';
import { useOverflowCue } from './use-overflow-cue';

const OVERFLOW_CUE = 'Scroll sideways to see all columns.';

const PAGE_SIZES = [5, 10, STREAM_PAGE_SIZE, 50];

const ALL_SOURCES = { value: '', label: 'All source types' };
const SOURCE_OPTIONS: readonly SelectProps.Option[] = [
  ALL_SOURCES,
  ...SOURCE_TYPES.map((type) => ({ value: type, label: sourceLabel(type), description: type })),
];

/** What a stream's own description says of its status, or why it says nothing. */
function RowStatus({
  name,
  read,
  connection,
}: {
  name: string;
  read: FirehoseRead<StreamRead>;
  connection: AreaConnection;
}) {
  const { value, failure, refresh } = read;
  if (failure !== undefined) {
    return <RowReadFailure name={name} failure={failure} connection={connection} onRetry={refresh} />;
  }
  if (value === undefined) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  if (!value.found) {
    return (
      <StatusIndicator type="warning">
        Delivery stream <NameText name={name} /> was not found.
      </StatusIndicator>
    );
  }
  return <StatusText status={value.stream.DeliveryStreamStatus} />;
}

function summaryOf({ value }: StreamRow): StreamSummary | undefined {
  return value?.found ? streamSummary(value.stream) : undefined;
}

function columnsFor(connection: AreaConnection): TableProps.ColumnDefinition<StreamRow>[] {
  return [
    {
      id: 'name',
      header: 'Name',
      isRowHeader: true,
      minWidth: '26ch',
      cell: ({ name }) => <StreamLink name={name} />,
    },
    {
      id: 'status',
      header: 'Status',
      minWidth: '20ch',
      cell: (row) => <RowStatus name={row.name} read={row} connection={connection} />,
    },
    {
      id: 'source',
      header: 'Source',
      cell: (row) => {
        const type = summaryOf(row)?.sourceType;
        return <ValueText kind="fixed" value={type && sourceLabel(type)} none="-" />;
      },
    },
    {
      id: 'destination',
      header: 'Destination',
      cell: (row) => {
        const kinds = summaryOf(row)?.destinationKinds ?? [];
        return <ValueText kind="fixed" value={kinds.map(destinationLabel).join(', ')} none="-" />;
      },
    },
    {
      id: 'created',
      header: 'Created',
      minWidth: '22ch',
      cell: (row) => <ValueText kind="fixed" value={creationDateText(summaryOf(row)?.createdAt)} />,
    },
  ];
}

/** The status of a stream just created that the shown page does not hold. */
function CreatedElsewhere({ connection, name }: { connection: AreaConnection; name: string }) {
  const read = useStream(connection, name);
  return (
    <SpaceBetween direction="horizontal" size="xs">
      <span>
        Not on this page: <StreamLink name={name} />
      </span>
      <RowStatus name={name} read={read} connection={connection} />
    </SpaceBetween>
  );
}

export function DeliveryStreamsPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('delivery streams');
  const follow = useFollow();
  const modalRoot = useAreaModalRoot();
  const outcome = useListOutcome();
  const [created] = useState(outcome.created);
  const [awaiting, setAwaiting] = useState(outcome.accepted);
  const [type, setType] = useState<DeliveryStreamType>();
  const [pageSize, setPageSize] = useState(STREAM_PAGE_SIZE);
  const filter = useRef<SelectProps.Ref>(null);
  const listing = useStreamListing(connection, { type, pageSize });
  const { rows, failure } = listing;
  const { tableSection, overflows } = useOverflowCue(!listing.loading && rows !== undefined && rows.length > 0);
  const unavailable = failure?.kind === 'not-implemented';
  if (awaiting && rows !== undefined) setAwaiting(false);

  let empty = (
    <SpaceBetween size="xs" alignItems="center">
      <strong>No delivery streams</strong>
      <Box color="inherit">Create a delivery stream to get started.</Box>
    </SpaceBetween>
  );
  if (failure !== undefined) {
    empty = (
      <FirehoseReadFailure
        failure={failure}
        connection={connection}
        item="delivery streams"
        onRetry={listing.refresh}
        accepted={awaiting}
      />
    );
  } else if (listing.pastEnd) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <strong>No delivery streams on this page</strong>
        <Button onClick={() => listing.goToPage(listing.currentPage - 1)}>Previous</Button>
      </SpaceBetween>
    );
  } else if (type !== undefined) {
    empty = (
      <SpaceBetween size="xs" alignItems="center">
        <strong>No delivery streams match this source type.</strong>
        <Button
          onClick={() => {
            setType(undefined);
            // This button goes with the empty state.
            filter.current?.focus();
          }}
        >
          Clear filter
        </Button>
      </SpaceBetween>
    );
  }

  const createdElsewhere = created !== undefined && rows !== undefined && rows.every(({ name }) => name !== created);

  return (
    <div ref={tableSection}>
      <Table
        variant="full-page"
        ariaLabels={{ tableLabel: overflows ? `${STREAMS_TITLE}. ${OVERFLOW_CUE}` : STREAMS_TITLE }}
        items={rows ?? []}
        trackBy="name"
        columnDefinitions={columnsFor(connection)}
        wrapLines
        loading={listing.loading}
        loadingText="Loading delivery streams…"
        empty={empty}
        header={
          <Header
            variant="awsui-h1-sticky"
            description={
              (createdElsewhere || overflows) && (
                <>
                  {createdElsewhere && <CreatedElsewhere connection={connection} name={created} />}
                  {overflows && <div>{OVERFLOW_CUE}</div>}
                </>
              )
            }
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={listing.refresh} disabled={unavailable} />
                <Button variant="primary" href={CREATE_STREAM_PATH} onFollow={follow}>
                  {CREATE_STREAM_TITLE}
                </Button>
              </SpaceBetween>
            }
          >
            {STREAMS_TITLE}
          </Header>
        }
        filter={
          // No wider than its longest choice needs; a narrower page narrows it.
          <div style={{ maxInlineSize: '40ch' }}>
            <Select
              ref={filter}
              inlineLabelText="Source type"
              options={SOURCE_OPTIONS}
              selectedOption={SOURCE_OPTIONS.find(({ value }) => value === type) ?? ALL_SOURCES}
              disabled={unavailable}
              onChange={({ detail }) => setType(SOURCE_TYPES.find((each) => each === detail.selectedOption.value))}
            />
          </div>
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
        preferences={
          <CollectionPreferences
            {...modalRoot}
            title="Preferences"
            confirmLabel="Confirm"
            cancelLabel="Cancel"
            closeAriaLabel="Close modal"
            disabled={unavailable}
            preferences={{ pageSize }}
            pageSizePreference={{
              title: 'Page size',
              options: PAGE_SIZES.map((size) => ({ value: size, label: `${String(size)} delivery streams` })),
            }}
            onConfirm={({ detail }) => setPageSize(detail.pageSize ?? pageSize)}
          />
        }
      />
    </div>
  );
}
