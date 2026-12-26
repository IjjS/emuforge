import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useLayoutEffect, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import {
  ACME_VALIDATIONS_TITLE,
  acmeValidationId,
  acmeValidationPath,
  CREATE_ACME_VALIDATION_PATH,
  CREATE_ACME_VALIDATION_TITLE,
} from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import { useParentEndpoint } from '../shared/parent-endpoint';
import { ParentField, ParentScope } from '../shared/parent-field';
import type { ValidationRow } from './api';
import { useValidationListing } from './queries';
import { VALIDATION_RESULTS } from './results';
import { scopedPath, useScopedReceipt } from './scoped-results';

function ValidationLink({ arn }: { arn: string | undefined }) {
  const follow = useFollow();
  return arn ? (
    <Link href={acmeValidationPath(arn)} onFollow={follow}>
      <NameText name={acmeValidationId(arn)} />
    </Link>
  ) : (
    '-'
  );
}

function indicatorType(status: string): StatusIndicatorProps.Type {
  switch (status) {
    case 'VALID':
      return 'success';
    case 'INVALID':
      return 'error';
    case 'VALIDATING':
    case 'DELETING':
      return 'in-progress';
    default:
      return 'info';
  }
}

function ValidationStatus({ status }: { status: string | undefined }) {
  return status ? (
    <StatusIndicator type={indicatorType(status)}>
      <ValueText kind="fixed" value={status} />
    </StatusIndicator>
  ) : (
    '-'
  );
}

const columns: TableProps.ColumnDefinition<ValidationRow>[] = [
  { id: 'id', header: 'ID', isRowHeader: true, minWidth: '24ch', cell: ({ arn }) => <ValidationLink arn={arn} /> },
  {
    id: 'domain',
    header: 'Domain name',
    minWidth: '24ch',
    cell: ({ domain }) => <ValueText kind="name" value={domain} none="-" />,
  },
  { id: 'status', header: 'Status', minWidth: '20ch', cell: ({ status }) => <ValidationStatus status={status} /> },
  { id: 'type', header: 'Type', cell: ({ type }) => <ValueText kind="fixed" value={type} none="-" /> },
  {
    id: 'endpoint',
    header: 'ACME endpoint',
    minWidth: '40ch',
    cell: ({ endpointArn }) => <ValueText kind="address" value={endpointArn} none="-" />,
  },
];

interface ValidationTableProps {
  endpointArn: string;
  connection: AreaConnection;
  /** Told whether the emulator does not implement the list this table shows. */
  onUnavailable: (unavailable: boolean) => void;
}

function ValidationTable({ endpointArn, connection, onUnavailable }: ValidationTableProps) {
  const listing = useValidationListing(connection.engineOrigin, endpointArn);
  const { failure } = listing;
  const unavailable = failure?.kind === 'not-implemented';

  // Taken back when the table goes, so it never holds for another endpoint or emulator.
  useLayoutEffect(() => {
    if (!unavailable) return;
    onUnavailable(true);
    return () => onUnavailable(false);
  }, [unavailable, onUnavailable]);

  return (
    <Table
      ariaLabels={{ tableLabel: ACME_VALIDATIONS_TITLE }}
      header={<Header variant="h2">Domain validations</Header>}
      items={listing.items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading ACME domain validations…"
      empty={
        failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd
              ? 'No ACME domain validations on this page.'
              : 'No ACME domain validations for this endpoint.'}
          </Box>
        ) : (
          <AcmReadFailure
            failure={failure}
            connection={connection}
            resource="ACME domain validations"
            onRetry={listing.refresh}
          />
        )
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? (
          <TokenPagination listing={listing} of="ACME domain validations" />
        ) : undefined
      }
    />
  );
}

export function AcmeValidationsPage({ connection }: ScreenPageProps) {
  useShowsResources('ACME domain validations');
  const follow = useFollow();
  const parent = useParentEndpoint(connection.engineOrigin);
  const chosen = parent.state.kind === 'none' ? '' : parent.state.arn;
  const [unavailable, setUnavailable] = useState(false);
  useScopedReceipt(VALIDATION_RESULTS, chosen);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {/* The endpoint is looked for again first. Its validations are then read from their first page. */}
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                disabled={chosen === '' || unavailable}
                onClick={parent.refresh}
              />
              <Button variant="primary" href={scopedPath(CREATE_ACME_VALIDATION_PATH, chosen)} onFollow={follow}>
                {CREATE_ACME_VALIDATION_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {ACME_VALIDATIONS_TITLE}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container>
          <ParentField parent={parent} connection={connection} />
        </Container>
        <ParentScope parent={parent} connection={connection}>
          {({ arn }) => <ValidationTable endpointArn={arn} connection={connection} onUnavailable={setUnavailable} />}
        </ParentScope>
      </SpaceBetween>
    </ContentLayout>
  );
}
