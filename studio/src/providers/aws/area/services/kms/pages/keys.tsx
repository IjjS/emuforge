import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import { ReadFailure } from '../../../components/failure-states';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { KMS_OPERATIONS, type CustomerKey } from '../api';
import { KeyState } from '../components/lifecycle/key-state';
import { keyPath, KEYS_TITLE, regionalPath } from '../paths';
import { connectionFailure, readFailureState, useCustomerKeys } from '../queries';
import { RegionField } from '../region-field';
import { useRegionScope } from '../region-scope';
import { KEY_CREATE_PATH } from './create';

const OVERFLOW_HINT = 'Scroll sideways to see all columns.';

function KeysVisit({ connection }: Pick<ScreenPageProps, 'connection'>) {
  const handleFollow = useFollow();
  const scope = useRegionScope(connection);
  const accepted = scope.status === 'accepted';
  const region = accepted ? scope.region : undefined;
  const [generation, setGeneration] = useState(0);
  const tableSection = useRef<HTMLDivElement>(null);
  const recoverySection = useRef<HTMLDivElement>(null);
  const refreshButton = useRef<ButtonProps.Ref>(null);
  const [overflows, setOverflows] = useState(false);
  const offline = connectionFailure(connection, KMS_OPERATIONS.listKeys);
  const attempted = generation > 0 || scope.attempted;
  const listing = useCustomerKeys(
    connection.engineOrigin,
    accepted && (offline === undefined || attempted),
    generation,
    region,
    scope.visit,
  );
  const loading = listing.loading || scope.status === 'checking';
  const failure = accepted
    ? (listing.failure ?? (attempted ? undefined : offline))
    : scope.status === 'failed'
      ? scope.failure
      : undefined;
  const recovery =
    failure === undefined
      ? undefined
      : readFailureState(failure, connection, `${accepted ? 'key list' : 'Regions'} (${failure.operation})`);
  const handleRefresh = () => {
    if (accepted) setGeneration((current) => current + 1);
    else scope.retry();
  };
  const handleRetry = () => {
    const section = recoverySection.current;
    const focused = section?.ownerDocument.activeElement;
    // The table removes Retry as soon as the new read starts.
    if (focused instanceof HTMLButtonElement && section?.contains(focused)) refreshButton.current?.focus();
    if (accepted && offline === undefined) listing.refresh();
    else handleRefresh();
  };
  const hasRows = listing.items !== undefined && listing.items.length > 0;
  const showOverflow = hasRows && overflows;

  useEffect(() => {
    const table = tableSection.current?.querySelector('table');
    const scrollPane = table?.parentElement;
    if (!hasRows || !table || !scrollPane) return;
    const measure = () => setOverflows(scrollPane.scrollWidth > scrollPane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [hasRows]);

  return (
    <div ref={tableSection}>
      <div className="aws-area-announcer" role="status" aria-atomic="true">
        {loading ? '' : recovery?.firstText}
      </div>
      <Table<CustomerKey>
        variant="full-page"
        ariaLabels={{ tableLabel: showOverflow ? `${KEYS_TITLE}. ${OVERFLOW_HINT}` : KEYS_TITLE }}
        trackBy="id"
        items={listing.items ?? []}
        wrapLines
        columnDefinitions={[
          { id: 'status', header: 'Status', cell: ({ state }) => <KeyState state={state} /> },
          {
            id: 'key-id',
            header: 'Key ID',
            isRowHeader: true,
            minWidth: '24ch',
            cell: ({ id }) => (
              <Link href={keyPath(id, region)} onFollow={handleFollow}>
                <ValueText kind="name" value={id} />
              </Link>
            ),
          },
          {
            id: 'alias',
            header: 'Aliases',
            minWidth: '24ch',
            cell: ({ aliases }) =>
              aliases.length === 0 ? (
                '–'
              ) : (
                <SpaceBetween size="xxxs">
                  {aliases.map((alias) => (
                    <ValueText key={alias} kind="address" value={alias} />
                  ))}
                </SpaceBetween>
              ),
          },
          {
            id: 'description',
            header: 'Description',
            cell: ({ description }) => <ValueText kind="text" value={description} none="–" />,
          },
        ]}
        loading={loading}
        loadingText={accepted ? 'Loading keys…' : 'Checking the Region…'}
        filter={
          <Grid gridDefinition={[{ colspan: { default: 12, xs: 6 } }]}>
            <RegionField connection={connection} scope={scope} />
          </Grid>
        }
        empty={
          recovery === undefined ? (
            <Box textAlign="center" variant="strong">
              {scope.status === 'invalid'
                ? 'Keys are listed after you choose a Region'
                : listing.openEnd || listing.pagesCount > 1
                  ? 'No customer managed keys on this page'
                  : 'No customer managed keys'}
            </Box>
          ) : (
            <div ref={recoverySection}>
              <ReadFailure state={recovery} onRetry={handleRetry} />
            </div>
          )
        }
        header={
          <Header
            variant="awsui-h1-sticky"
            description={showOverflow ? OVERFLOW_HINT : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button ref={refreshButton} iconName="refresh" ariaLabel="Refresh" onClick={handleRefresh} />
                <Button
                  variant="primary"
                  disabled={!accepted}
                  href={regionalPath(KEY_CREATE_PATH, region)}
                  onFollow={handleFollow}
                >
                  Create key
                </Button>
              </SpaceBetween>
            }
          >
            {KEYS_TITLE}
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={listing.currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={loading}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={({ detail }) => listing.goToPage(detail.currentPageIndex)}
          />
        }
      />
    </div>
  );
}

export function KeysPage({ connection }: ScreenPageProps) {
  useShowsResources('keys');
  const connected = connection.result === undefined || connection.result.kind === 'connected';
  return <KeysVisit key={JSON.stringify([connection.engineOrigin, connected])} connection={connection} />;
}
