import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useState } from 'react';

import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import {
  certificateId,
  certificatePath,
  CERTIFICATES_TITLE,
  IMPORT_CERTIFICATE_PATH,
  IMPORT_CERTIFICATE_TITLE,
  REQUEST_CERTIFICATE_PATH,
  REQUEST_CERTIFICATE_TITLE,
} from '../../paths';
import { CertificateStatus } from '../../shared/certificate-status';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import { ExpiryEvents } from '../actions/expiry';
import type { CertificateRow } from './api';
import { useCertificateListing } from './queries';
import { CertificateSearchForm, SEARCH_LABELS } from './search-form';

// Leave room for 24-character names and the table cell padding.
const NAME_COLUMN_MIN_WIDTH = 'calc(28ch + 32px)';
// An ID is a UUID, which takes two lines here and leaves the width to the columns after it.
const ID_COLUMN_MIN_WIDTH = 'calc(20ch + 32px)';
// The longest status beside its icon, and a date on two lines, so neither makes a row taller than its ID.
const STATUS_COLUMN_MIN_WIDTH = 'calc(23ch + 32px)';
const DATE_COLUMN_MIN_WIDTH = 'calc(20ch + 32px)';

function CertificateLink({ arn }: { arn: string | undefined }) {
  const follow = useFollow();
  return arn ? (
    <Link href={certificatePath(arn)} onFollow={follow}>
      <NameText name={certificateId(arn)} />
    </Link>
  ) : (
    '-'
  );
}

function yesNo(value: boolean | undefined) {
  if (value === undefined) return '-';
  return value ? 'Yes' : 'No';
}

const columns: TableProps.ColumnDefinition<CertificateRow>[] = [
  {
    id: 'domain',
    header: 'Domain name',
    minWidth: NAME_COLUMN_MIN_WIDTH,
    cell: ({ domainName }) => <NameText name={domainName} none="-" />,
  },
  {
    id: 'id',
    header: 'Certificate ID',
    isRowHeader: true,
    minWidth: ID_COLUMN_MIN_WIDTH,
    cell: ({ arn }) => <CertificateLink arn={arn} />,
  },
  {
    id: 'status',
    header: 'Status',
    minWidth: STATUS_COLUMN_MIN_WIDTH,
    cell: ({ status }) => <CertificateStatus status={status} />,
  },
  {
    id: 'expires',
    header: 'Expires',
    minWidth: DATE_COLUMN_MIN_WIDTH,
    cell: ({ expires }) => <ValueText kind="fixed" value={creationDateText(expires)} />,
  },
  { id: 'type', header: 'Type', cell: ({ type }) => <ValueText kind="fixed" value={type} none="-" /> },
  {
    id: 'algorithm',
    header: 'Key algorithm',
    cell: ({ keyAlgorithm }) => <ValueText kind="fixed" value={keyAlgorithm} none="-" />,
  },
  { id: 'in-use', header: 'In use', cell: ({ inUse }) => yesNo(inUse) },
  {
    id: 'export-option',
    header: 'Export option',
    cell: ({ exportOption }) => <ValueText kind="fixed" value={exportOption} none="-" />,
  },
  { id: 'exported', header: 'Exported', cell: ({ exported }) => yesNo(exported) },
];

export function CertificatesPage({ connection }: ScreenPageProps) {
  useShowsResources('certificates');
  const follow = useFollow();
  const listing = useCertificateListing(connection.engineOrigin);
  const { search, failure } = listing;
  const [searchUnsupported, setSearchUnsupported] = useState(false);
  if (search !== undefined && failure?.kind === 'not-implemented' && !searchUnsupported) setSearchUnsupported(true);

  let empty = 'No certificates in your local emulator.';
  if (listing.pastEnd) empty = 'No certificates on this page.';
  else if (search !== undefined) empty = 'No certificates match this search.';

  return (
    <Table
      variant="full-page"
      ariaLabels={{ tableLabel: CERTIFICATES_TITLE }}
      items={listing.items ?? []}
      columnDefinitions={columns}
      wrapLines
      loading={listing.loading}
      loadingText="Loading certificates…"
      empty={
        failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {empty}
          </Box>
        ) : (
          <AcmReadFailure failure={failure} connection={connection} resource="certificates" onRetry={listing.refresh} />
        )
      }
      header={
        <Header
          variant="awsui-h1-sticky"
          description={search && `Showing matches for ${SEARCH_LABELS[search.mode].toLowerCase()} “${search.text}”.`}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={listing.refreshFromStart}
                disabled={failure?.kind === 'not-implemented'}
              />
              <ExpiryEvents connection={connection} />
              <Button href={IMPORT_CERTIFICATE_PATH} onFollow={follow}>
                {IMPORT_CERTIFICATE_TITLE}
              </Button>
              <Button variant="primary" href={REQUEST_CERTIFICATE_PATH} onFollow={follow}>
                {REQUEST_CERTIFICATE_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          {CERTIFICATES_TITLE}
        </Header>
      }
      filter={
        <CertificateSearchForm
          active={search !== undefined}
          unavailable={searchUnsupported}
          onSubmit={listing.submit}
        />
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? <TokenPagination listing={listing} of="certificates" /> : undefined
      }
    />
  );
}
