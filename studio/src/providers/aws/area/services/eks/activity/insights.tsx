import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { ClusterSectionProps } from '../contracts';
import {
  EKS_KEYS,
  useInsight,
  useInsightListing,
  useInsightsRefresh,
  useStartInsightsRefresh,
  useVisit,
} from '../queries';
import { LIST_PAGE_SIZE, OPERATIONS } from '../requests/client';
import type { InsightRow, InsightsRefresh, StartedInsightsRefresh } from '../requests/insights';
import { InsightFields } from './insight-detail';
import { DateText, EmptyList, ListPagination, ListPreferences, NONE, RecordState, StatusText } from './parts';
import { insightStatusType, refreshStatusType } from './status';
import {
  REVEAL_MARGIN,
  useKeptUnavailable,
  useRefreshes,
  useReveal,
  useRowActivation,
  useSettledSince,
  useUnavailable,
} from './use-activity';
import { WriteRefusal } from './write-dialog';

// The widths keep the ID in view at 1280, where the columns of fixed words take most of the table.
const COLUMNS: TableProps.ColumnDefinition<InsightRow>[] = [
  {
    id: 'name',
    header: 'Name',
    isRowHeader: true,
    minWidth: 140,
    cell: ({ name }) => <ValueText kind="text" value={name} none={NONE} />,
  },
  {
    id: 'status',
    header: 'Status',
    minWidth: 130,
    cell: ({ insightStatus }) => <StatusText status={insightStatus?.status} typeOf={insightStatusType} />,
  },
  {
    id: 'category',
    header: 'Category',
    cell: ({ category }) => <ValueText kind="fixed" value={category} none={NONE} />,
  },
  {
    id: 'version',
    header: 'Kubernetes version',
    cell: ({ kubernetesVersion }) => <ValueText kind="fixed" value={kubernetesVersion} none={NONE} />,
  },
  {
    id: 'refreshed',
    header: 'Last refresh',
    minWidth: 115,
    cell: ({ lastRefreshTime }) => <DateText date={lastRefreshTime} />,
  },
  { id: 'id', header: 'Insight ID', minWidth: 170, cell: ({ id }) => <ValueText kind="name" value={id} /> },
];

function RefreshStatus({ refresh }: { refresh: InsightsRefresh }) {
  return (
    <KeyValuePairs
      columns={4}
      minColumnWidth={180}
      items={[
        { label: 'Refresh status', value: <StatusText status={refresh.status} typeOf={refreshStatusType} /> },
        { label: 'Refresh message', value: <ValueText kind="text" value={refresh.message} none={NONE} /> },
        { label: 'Refresh started', value: <DateText date={refresh.startedAt} /> },
        { label: 'Refresh ended', value: <DateText date={refresh.endedAt} /> },
      ]}
    />
  );
}

/** What EKS reports about the cluster, readable whether or not a refresh was ever started. */
export function Insights({ connection, cluster, refreshes, onResult }: ClusterSectionProps) {
  const endpoint = connection.engineOrigin;
  const { name } = cluster;
  const beginVisit = useVisit(name);
  const [selected, setSelected] = useState<string>();

  const [pageSize, setPageSize] = useState(LIST_PAGE_SIZE);
  const list = useKeptUnavailable();
  const listing = list.kept(useInsightListing(list.unavailable ? undefined : endpoint, name, pageSize));
  const detail = useKeptUnavailable();
  const insight = detail.kept(useInsight(detail.unavailable ? undefined : endpoint, name, selected));
  const { target: insightRef, reveal } = useReveal(!insight.loading);
  const activation = useRowActivation(reveal);
  // The height of the detail left for another one, kept while that is read: a shorter page would move the list.
  const [leftHeight, setLeftHeight] = useState<number>();
  const record = useKeptUnavailable();
  const status = record.kept(useInsightsRefresh(record.unavailable ? undefined : endpoint, name));
  const start = useStartInsightsRefresh(endpoint, name);
  const unavailable = useUnavailable(OPERATIONS.startInsightsRefresh, start.failure);
  const reload = () => {
    // A refusal is about what was shown before this. A refresh still pending goes on, and a 501 stays on its button.
    start.clear();
    status.refresh();
    listing.refresh();
    insight.refresh();
  };
  useRefreshes(refreshes, reload);
  const nothingToReload =
    list.unavailable !== undefined &&
    record.unavailable !== undefined &&
    (selected === undefined || detail.unavailable !== undefined);

  const since = useSettledSince(EKS_KEYS.insightsRefresh(name));
  // Shown in place of what was read before it, and gone for good once the read after it settles, also with a failure.
  // A read answered 501 never tells more, so the accepted status then stays, beside that 501.
  const [accepted, setAccepted] = useState<StartedInsightsRefresh>();
  const noStatusRead = status.failure?.kind === 'not-implemented';
  if (accepted !== undefined && since.settled && !noStatusRead) setAccepted(undefined);

  function handleStart() {
    const isCurrent = beginVisit();
    start.submit(undefined, (refresh) => {
      if (!isCurrent()) return;
      since.mark();
      setAccepted(refresh);
      onResult([
        {
          type: 'success',
          content: (
            <>
              Insight refresh requested for <NameText name={name} />.
            </>
          ),
        },
      ]);
    });
  }

  const rows = listing.items ?? [];
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="What EKS reports after checking this cluster."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                disabled={nothingToReload}
                disabledReason={nothingToReload ? 'The emulator implements none of these reads.' : undefined}
                onClick={reload}
              >
                Reload
              </Button>
              <Button
                loading={start.pending}
                loadingText="Requesting an insight refresh"
                disabled={unavailable !== undefined}
                disabledReason={unavailable}
                onClick={handleStart}
              >
                Refresh insights
              </Button>
            </SpaceBetween>
          }
        >
          Insights
        </Header>
      }
    >
      <SpaceBetween size="l">
        {start.failure !== undefined && (
          <div role="alert">
            <WriteRefusal failure={start.failure} title="Could not refresh the insights." />
          </div>
        )}
        {accepted !== undefined && (
          <RefreshStatus refresh={{ startedAt: undefined, endedAt: undefined, ...accepted }} />
        )}
        {(accepted === undefined || noStatusRead) && (
          <RecordState
            read={status}
            connection={connection}
            resource={accepted === undefined ? 'refresh status' : 'progress of this refresh'}
            clusterName={name}
            // The insights below can still say when each was last refreshed, so this says whose record is missing.
            missing={<KeyValuePairs items={[{ label: 'Insight refresh record', value: 'No refresh recorded' }]} />}
          >
            {(refresh) => <RefreshStatus refresh={refresh} />}
          </RecordState>
        )}
        <div {...activation}>
          <Table
            variant="borderless"
            ariaLabels={{
              tableLabel: 'Insights',
              selectionGroupLabel: 'Choose an insight',
              itemSelectionLabel: (_selection, row) => `Insight ${row.name ? nameIdentity(row.name) : row.id}`,
            }}
            items={rows}
            trackBy="id"
            selectionType="single"
            selectedItems={rows.filter(({ id }) => id === selected)}
            onSelectionChange={({ detail }) => {
              setLeftHeight(insightRef.current?.offsetHeight);
              setSelected(detail.selectedItems[0]?.id);
            }}
            columnDefinitions={COLUMNS}
            wrapLines
            loading={listing.loading}
            loadingText="Loading insights"
            empty={
              <EmptyList
                listing={listing}
                connection={connection}
                things="insights"
                resource="insight list"
                none="No insights"
              />
            }
            pagination={<ListPagination listing={listing} of="insights" />}
            preferences={
              <ListPreferences
                title="Insight list preferences"
                things="insights"
                pageSize={pageSize}
                disabled={list.unavailable !== undefined}
                onChange={setPageSize}
              />
            }
          />
        </div>
        {selected === undefined ? (
          rows.length > 0 && <Box color="text-body-secondary">Choose an insight to see its reason and advice.</Box>
        ) : (
          <div
            ref={insightRef}
            tabIndex={-1}
            style={{ ...REVEAL_MARGIN, minHeight: insight.loading ? leftHeight : undefined }}
            role="group"
            aria-label={`Insight ${selected}`}
          >
            <SpaceBetween size="m">
              <Header variant="h3">Selected insight</Header>
              <RecordState
                read={insight}
                connection={connection}
                resource="insight"
                clusterName={name}
                missing={`Insight ${selected} was not found.`}
              >
                {(value) => <InsightFields insight={value} />}
              </RecordState>
            </SpaceBetween>
          </div>
        )}
      </SpaceBetween>
    </Container>
  );
}
