import './validations.css';

import type { DomainValidation } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { nameIdentity } from '../../../../components/name-identity';
import { NameText } from '../../../../components/name-text';
import { ValueText } from '../../../../components/value-text';
import { CertificateStatus } from '../../shared/certificate-status';
import { AcmReadFailure } from '../../shared/read-failure';
import { TokenPagination } from '../../shared/token-pagination';
import type { ValidationRow } from './api';
import type { useDomainValidations } from './queries';

function hasDetails({ validationDomain, emails, record }: ValidationRow) {
  return record !== undefined || validationDomain !== undefined || emails !== undefined;
}

/** What a validation asks for: its DNS record, or the domain and addresses its email goes to. */
function ValidationDetails({ domainName, configuration, validationDomain, emails, record }: ValidationRow) {
  const of = [domainName && nameIdentity(domainName), configuration === 'Requested' ? '(requested)' : undefined]
    .filter(Boolean)
    .join(' ');
  const copyLabel = (what: string) => (of === '' ? what : `${what} for ${of}`);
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

/** One value of a validation. The column names it for assistive technology, so its visible label is left out there. */
function ValidationCell({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div role="cell">
      {label !== undefined && (
        <div aria-hidden="true">
          <Box variant="awsui-key-label">{label}</Box>
        </div>
      )}
      {children}
    </div>
  );
}

/**
 * Validations as a table whose rows are stacked blocks, so a record or an address has the whole width at every size.
 * `configured` rows also say which of the domain's configurations they are.
 */
function ValidationBlocks({
  label,
  rows,
  configured = false,
}: {
  label: string;
  rows: readonly ValidationRow[];
  configured?: boolean;
}) {
  const columns = ['Domain name', ...(configured ? ['Configuration'] : []), 'Status', 'Method', 'Validation details'];
  return (
    <div role="table" aria-label={label} className="acm-validations">
      <div role="row" className="acm-validations-columns">
        {columns.map((column) => (
          <span key={column} role="columnheader">
            {column}
          </span>
        ))}
      </div>
      <ColumnLayout columns={1} borders="horizontal">
        {rows.map((row, index) => (
          <div key={index} role="row">
            <SpaceBetween size="s">
              <div role="rowheader">
                <Box fontWeight="bold">
                  <NameText name={row.domainName} none="-" />
                </Box>
              </div>
              <ColumnLayout columns={configured ? 3 : 2} minColumnWidth={150}>
                {configured && <ValidationCell label="Configuration">{row.configuration ?? '-'}</ValidationCell>}
                <ValidationCell label="Status">
                  <CertificateStatus status={row.status} />
                </ValidationCell>
                <ValidationCell label="Method">
                  <ValueText kind="fixed" value={row.method} none="-" />
                </ValidationCell>
              </ColumnLayout>
              {hasDetails(row) ? (
                <ValidationCell>
                  <ValidationDetails {...row} />
                </ValidationCell>
              ) : (
                <ValidationCell label="Validation details">-</ValidationCell>
              )}
            </SpaceBetween>
          </div>
        ))}
      </ColumnLayout>
    </div>
  );
}

export function DomainValidations({
  listing,
  connection,
}: {
  listing: ReturnType<typeof useDomainValidations>;
  connection: AreaConnection;
}) {
  const rows = listing.items ?? [];
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            (listing.pagesCount > 1 || listing.openEnd) && <TokenPagination listing={listing} of="domain validations" />
          }
        >
          Domain validations
        </Header>
      }
    >
      {listing.loading ? (
        <StatusIndicator type="loading">Loading domain validations…</StatusIndicator>
      ) : listing.failure !== undefined ? (
        <AcmReadFailure
          failure={listing.failure}
          connection={connection}
          resource="domain validations"
          onRetry={listing.refresh}
        />
      ) : rows.length === 0 ? (
        <Box>{listing.pastEnd ? 'No domain validations on this page.' : 'No domain validations returned.'}</Box>
      ) : (
        <ValidationBlocks label="Domain validations" rows={rows} configured />
      )}
    </Container>
  );
}

/** The validations of a renewal, which arrive whole with the certificate. */
export function RenewalValidations({ rows }: { rows: readonly ValidationRow[] }) {
  return (
    <SpaceBetween size="s">
      <Header variant="h3">Renewal validations</Header>
      <ValidationBlocks label="Renewal validations" rows={rows} />
    </SpaceBetween>
  );
}

/** Every redirect the certificate's own read returned, whatever the paged validations show. */
export function HttpRedirects({ redirects }: { redirects: readonly DomainValidation[] }) {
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
