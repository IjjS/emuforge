import type { DomainValidation } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';

import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { nameIdentity } from '../../../../components/name-identity';
import { NameText } from '../../../../components/name-text';
import { ValueText } from '../../../../components/value-text';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import type { ValidationRow } from './api';
import type { useDomainValidations } from './queries';

/** What a validation asks for: its DNS record, or the domain and addresses its email goes to. */
function ValidationDetails({ domainName, configuration, validationDomain, emails, record }: ValidationRow) {
  const of = [domainName && nameIdentity(domainName), configuration === 'Requested' ? '(requested)' : undefined]
    .filter(Boolean)
    .join(' ');
  const copyLabel = (what: string) => (of === '' ? what : `${what} for ${of}`);
  if (record === undefined && validationDomain === undefined && emails === undefined) return '-';
  return (
    <SpaceBetween size="xs">
      {record !== undefined && (
        <>
          <div>
            <Box variant="awsui-key-label">Record name</Box>
            <CopyValue label={copyLabel('record name')} kind="name" value={record.name} none="-" />
          </div>
          <div>
            <Box variant="awsui-key-label">Record type</Box>
            <ValueText kind="fixed" value={record.type} none="-" />
          </div>
          <div>
            <Box variant="awsui-key-label">Record value</Box>
            <CopyValue label={copyLabel('record value')} kind="name" value={record.value} none="-" />
          </div>
        </>
      )}
      {validationDomain !== undefined && (
        <div>
          <Box variant="awsui-key-label">Validation domain</Box>
          <ValueText kind="name" value={validationDomain} none="-" />
        </div>
      )}
      {emails !== undefined && (
        <div>
          <Box variant="awsui-key-label">Email addresses</Box>
          {emails.length === 0
            ? 'No addresses returned.'
            : emails.map((email, index) => (
                <div key={index}>
                  <ValueText kind="name" value={email} />
                </div>
              ))}
        </div>
      )}
    </SpaceBetween>
  );
}

const domainColumn: TableProps.ColumnDefinition<ValidationRow> = {
  id: 'domain',
  header: 'Domain name',
  isRowHeader: true,
  minWidth: 'calc(24ch + 32px)',
  cell: ({ domainName }) => <NameText name={domainName} none="-" />,
};
const configurationColumn: TableProps.ColumnDefinition<ValidationRow> = {
  id: 'configuration',
  header: 'Configuration',
  cell: ({ configuration }) => configuration ?? '-',
};
const resultColumns: readonly TableProps.ColumnDefinition<ValidationRow>[] = [
  { id: 'status', header: 'Status', cell: ({ status }) => <ValueText kind="fixed" value={status} none="-" /> },
  { id: 'method', header: 'Method', cell: ({ method }) => <ValueText kind="fixed" value={method} none="-" /> },
  { id: 'details', header: 'Validation details', minWidth: '36ch', cell: ValidationDetails },
];

export function DomainValidations({
  listing,
  connection,
}: {
  listing: ReturnType<typeof useDomainValidations>;
  connection: AreaConnection;
}) {
  return (
    <Table
      ariaLabels={{ tableLabel: 'Domain validations' }}
      header={<Header variant="h2">Domain validations</Header>}
      items={listing.items ?? []}
      columnDefinitions={[domainColumn, configurationColumn, ...resultColumns]}
      wrapLines
      cellVerticalAlign="top"
      loading={listing.loading}
      loadingText="Loading domain validations…"
      empty={
        listing.failure === undefined ? (
          <Box textAlign="center" color="inherit">
            {listing.pastEnd ? 'No domain validations on this page.' : 'No domain validations returned.'}
          </Box>
        ) : (
          <AcmReadFailure
            failure={listing.failure}
            connection={connection}
            resource="domain validations"
            onRetry={listing.refresh}
          />
        )
      }
      pagination={
        listing.pagesCount > 1 || listing.openEnd ? (
          <TokenPagination listing={listing} of="domain validations" />
        ) : undefined
      }
    />
  );
}

/** The validations of a renewal, which arrive whole with the certificate. */
export function RenewalValidations({ rows }: { rows: readonly ValidationRow[] }) {
  return (
    <Table
      variant="embedded"
      ariaLabels={{ tableLabel: 'Renewal validations' }}
      header={<Header variant="h3">Renewal validations</Header>}
      items={rows}
      columnDefinitions={[domainColumn, ...resultColumns]}
      wrapLines
      cellVerticalAlign="top"
    />
  );
}

/** Every redirect the certificate's own read returned, whatever the paged validations show. */
export function HttpRedirects({ validations }: { validations: readonly DomainValidation[] | undefined }) {
  const redirects = (validations ?? []).filter(({ HttpRedirect }) => HttpRedirect !== undefined);
  if (redirects.length === 0) return null;
  return (
    <Container header={<Header variant="h2">HTTP redirects</Header>}>
      <SpaceBetween size="l">
        {redirects.map(({ DomainName, HttpRedirect }, index) => {
          const domain = DomainName ? nameIdentity(DomainName) : '';
          const copyLabel = (what: string) => (domain === '' ? what : `${what} for ${domain}`);
          return (
            <KeyValuePairs
              key={index}
              columns={3}
              minColumnWidth={200}
              items={[
                { label: 'Domain name', value: <NameText name={DomainName} none="-" /> },
                {
                  label: 'Redirect from',
                  value: <CopyValue label={copyLabel('redirect from')} value={HttpRedirect?.RedirectFrom} none="-" />,
                },
                {
                  label: 'Redirect to',
                  value: <CopyValue label={copyLabel('redirect to')} value={HttpRedirect?.RedirectTo} none="-" />,
                },
              ]}
            />
          );
        })}
      </SpaceBetween>
    </Container>
  );
}
