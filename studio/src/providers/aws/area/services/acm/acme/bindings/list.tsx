import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useLayoutEffect, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import {
  ACME_BINDINGS_TITLE,
  acmeBindingId,
  acmeBindingPath,
  CREATE_ACME_BINDING_PATH,
  CREATE_ACME_BINDING_TITLE,
} from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import { useParentEndpoint } from '../shared/parent-endpoint';
import { ParentField, ParentScope } from '../shared/parent-field';
import { scopedPath, useScopedReceipt } from '../validations/scoped-results';
import type { BindingRow } from './api';
import { useBindingListing } from './queries';
import { BINDING_RESULTS } from './results';

function BindingLink({ arn }: { arn: string | undefined }) {
  const follow = useFollow();
  return arn ? (
    <Link href={acmeBindingPath(arn)} onFollow={follow}>
      <NameText name={acmeBindingId(arn)} />
    </Link>
  ) : (
    '-'
  );
}

const columns: TableProps.ColumnDefinition<BindingRow>[] = [
  { id: 'id', header: 'ID', isRowHeader: true, minWidth: '24ch', cell: ({ arn }) => <BindingLink arn={arn} /> },
  {
    id: 'role',
    header: 'Role ARN',
    minWidth: '32ch',
    cell: ({ roleArn }) => <ValueText kind="address" value={roleArn} none="-" />,
  },
  {
    id: 'expires',
    header: 'Expires',
    cell: ({ expires }) => <ValueText kind="fixed" value={creationDateText(expires)} />,
  },
  {
    id: 'revoked',
    header: 'Revoked',
    cell: ({ revoked }) => <ValueText kind="fixed" value={creationDateText(revoked)} />,
  },
];

interface BindingTableProps {
  endpointArn: string;
  connection: AreaConnection;
  /** Told whether the emulator does not implement the list this table shows. */
  onUnavailable: (unavailable: boolean) => void;
}

function BindingTable({ endpointArn, connection, onUnavailable }: BindingTableProps) {
  const listing = useBindingListing(connection.engineOrigin, endpointArn);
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
      ariaLabels={{ tableLabel: ACME_BINDINGS_TITLE }}
      header={<Header variant="h2">External account bindings</Header>}
      items={listing.items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading ACME external account bindings…"
      empty={
        failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd
              ? 'No ACME external account bindings on this page.'
              : 'No ACME external account bindings for this endpoint.'}
          </Box>
        ) : (
          <AcmReadFailure
            failure={failure}
            connection={connection}
            resource="ACME external account bindings"
            onRetry={listing.refresh}
          />
        )
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? (
          <TokenPagination listing={listing} of="ACME external account bindings" />
        ) : undefined
      }
    />
  );
}

export function AcmeBindingsPage({ connection }: ScreenPageProps) {
  useShowsResources('ACME external account bindings');
  const follow = useFollow();
  const parent = useParentEndpoint(connection.engineOrigin);
  const chosen = parent.state.kind === 'none' ? '' : parent.state.arn;
  const [unavailable, setUnavailable] = useState(false);
  useScopedReceipt(BINDING_RESULTS, chosen);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {/* The endpoint is looked for again first. Its bindings are then read from their first page. */}
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                disabled={chosen === '' || unavailable}
                onClick={parent.refresh}
              />
              <Button variant="primary" href={scopedPath(CREATE_ACME_BINDING_PATH, chosen)} onFollow={follow}>
                {CREATE_ACME_BINDING_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {ACME_BINDINGS_TITLE}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container>
          <ParentField parent={parent} connection={connection} />
        </Container>
        <ParentScope parent={parent} connection={connection}>
          {({ arn }) => <BindingTable endpointArn={arn} connection={connection} onUnavailable={setUnavailable} />}
        </ParentScope>
      </SpaceBetween>
    </ContentLayout>
  );
}
