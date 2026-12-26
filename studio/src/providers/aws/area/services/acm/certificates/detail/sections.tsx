import type { CertificateDetail, Tag } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs, { type KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { ValueText, type ValueKind } from '../../../../components/value-text';
import { AcmReadFailure } from '../../shared/read-failure';
import { describedValidationRow } from './api';
import type { useCertificateTags } from './queries';
import { RenewalValidations } from './validations';

type Pair = KeyValuePairsProps.Item;

function pair(label: string, value: string | undefined, kind: ValueKind = 'fixed'): Pair {
  return { label, value: <ValueText kind={kind} value={value} none="-" /> };
}

function datePair(label: string, date: Date | undefined): Pair {
  return pair(label, creationDateText(date));
}

/** A pair for a member that most certificates do not have: nothing when it was not returned. */
function returned<T>(value: T | undefined, build: (value: T) => Pair): Pair[] {
  return value === undefined ? [] : [build(value)];
}

function lines(values: readonly string[] | undefined, kind: ValueKind): ReactNode {
  return values?.length
    ? values.map((value, index) => (
        <div key={index}>
          <ValueText kind={kind} value={value} none="-" />
        </div>
      ))
    : '-';
}

function Pairs({ items }: { items: Pair[] }) {
  return <KeyValuePairs columns={3} minColumnWidth={200} items={items} />;
}

export function CertificateSummary({ certificate }: { certificate: CertificateDetail }) {
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <Pairs
        items={[
          pair('Status', certificate.Status),
          ...returned(certificate.FailureReason, (reason) => pair('Failure reason', reason)),
          ...returned(certificate.RevocationReason, (reason) => pair('Revocation reason', reason)),
          ...returned(certificate.RevokedAt, (date) => datePair('Revoked', date)),
          { label: 'ARN', value: <CopyValue label="ARN" value={certificate.CertificateArn} none="-" /> },
          {
            label: 'Domain name',
            value: <CopyValue label="domain name" kind="name" value={certificate.DomainName} none="-" />,
          },
          { label: 'Alternative names', value: lines(certificate.SubjectAlternativeNames, 'name') },
          pair('Type', certificate.Type),
          pair('Key pair origin', certificate.CertificateKeyPairOrigin),
          ...returned(certificate.ManagedBy, (manager) => pair('Managed by', manager)),
          ...returned(certificate.CertificateAuthorityArn, (arn) => ({
            label: 'Certificate authority ARN',
            value: <CopyValue label="certificate authority ARN" value={arn} none="-" />,
          })),
          ...returned(certificate.AcmeEndpointArn, (arn) => ({
            label: 'ACME endpoint ARN',
            value: <CopyValue label="ACME endpoint ARN" value={arn} none="-" />,
          })),
          ...returned(certificate.AcmeAccountId, (id) => ({
            label: 'ACME account ID',
            value: <CopyValue label="ACME account ID" kind="name" value={id} none="-" />,
          })),
          datePair('Created', certificate.CreatedAt),
          ...returned(certificate.IssuedAt, (date) => datePair('Issued', date)),
          ...returned(certificate.ImportedAt, (date) => datePair('Imported', date)),
          datePair('Valid from', certificate.NotBefore),
          datePair('Expires', certificate.NotAfter),
        ]}
      />
    </Container>
  );
}

export function CertificateUse({ uses }: { uses: readonly string[] | undefined }) {
  return (
    <Container header={<Header variant="h2">Used by</Header>}>
      {uses?.length ? (
        <SpaceBetween size="xs">
          {uses.map((arn, index) => (
            <CopyValue key={index} label={`ARN ${arn}`} value={arn} none="-" />
          ))}
        </SpaceBetween>
      ) : (
        <Box>No uses reported.</Box>
      )}
    </Container>
  );
}

export function CertificateSubject({ certificate }: { certificate: CertificateDetail }) {
  return (
    <Container header={<Header variant="h2">Subject and key</Header>}>
      <Pairs
        items={[
          pair('Subject', certificate.Subject, 'text'),
          pair('Issuer', certificate.Issuer, 'text'),
          {
            label: 'Serial number',
            value: <CopyValue label="serial number" kind="address" value={certificate.Serial} none="-" />,
          },
          pair('Key algorithm', certificate.KeyAlgorithm),
          pair('Signature algorithm', certificate.SignatureAlgorithm),
          {
            label: 'Key usages',
            value: lines(
              certificate.KeyUsages?.map(({ Name }) => Name ?? '-'),
              'fixed',
            ),
          },
          {
            label: 'Extended key usages',
            value: lines(
              certificate.ExtendedKeyUsages?.map(({ Name, OID }) =>
                [Name, OID && `(${OID})`].filter(Boolean).join(' '),
              ),
              'fixed',
            ),
          },
        ]}
      />
    </Container>
  );
}

export function CertificateOptions({ options }: { options: CertificateDetail['Options'] }) {
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="The stored validation method can differ from the method each domain uses, listed under Domain validations."
        >
          Options
        </Header>
      }
    >
      <Pairs
        items={[
          pair('Certificate transparency logging', options?.CertificateTransparencyLoggingPreference),
          pair('Export', options?.Export),
          { label: 'Stored validation method', value: options?.ValidationMethod ?? 'Not set' },
        ]}
      />
    </Container>
  );
}

export function CertificateRenewal({ certificate }: { certificate: CertificateDetail }) {
  const renewal = certificate.RenewalSummary;
  const update = certificate.UpdateSummary;
  const change = update?.DomainValidationMethodUpdateSummary;
  const validations = renewal?.DomainValidationOptions ?? [];
  return (
    <Container header={<Header variant="h2">Renewal and updates</Header>}>
      <SpaceBetween size="l">
        <Pairs
          items={[
            pair('Renewal eligibility', certificate.RenewalEligibility),
            ...(renewal === undefined
              ? []
              : [
                  pair('Renewal status', renewal.RenewalStatus),
                  ...returned(renewal.RenewalStatusReason, (reason) => pair('Renewal status reason', reason)),
                  datePair('Renewal updated', renewal.UpdatedAt),
                ]),
            ...(update === undefined
              ? []
              : [
                  pair('Update status', update.Status),
                  pair('Update type', update.Type),
                  ...(change === undefined
                    ? []
                    : [
                        pair('Previous validation method', change.From),
                        pair('Requested validation method', change.To),
                      ]),
                  datePair('Update requested', update.RequestedAt),
                  datePair('Update last changed', update.UpdatedAt),
                ]),
          ]}
        />
        {validations.length > 0 && <RenewalValidations rows={validations.map(describedValidationRow)} />}
      </SpaceBetween>
    </Container>
  );
}

export function CertificateTags({
  read,
  connection,
}: {
  read: ReturnType<typeof useCertificateTags>;
  connection: AreaConnection;
}) {
  return (
    <Table<Tag>
      ariaLabels={{ tableLabel: 'Tags' }}
      header={<Header variant="h2">Tags</Header>}
      items={read.value ?? []}
      wrapLines
      loading={read.value === undefined && read.failure === undefined}
      loadingText="Loading tags…"
      empty={
        read.failure === undefined ? (
          <Box textAlign="center" color="inherit">
            No tags for this certificate.
          </Box>
        ) : (
          <AcmReadFailure failure={read.failure} connection={connection} resource="tags" onRetry={read.refresh} />
        )
      }
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '24ch',
          cell: ({ Key }) => <NameText name={Key} none="-" />,
        },
        {
          id: 'value',
          header: 'Value',
          cell: ({ Value }) => <ValueText kind="text" value={Value} none={Value === undefined ? '-' : undefined} />,
        },
      ]}
    />
  );
}
