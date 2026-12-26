import type { AcmeDomainValidation, ResourceRecord } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import { ACME_VALIDATIONS_PATH, acmeEndpointPath, acmeValidationId } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { ResourceTags, useResourceTags } from '../shared/tags';
import { ValidationActions } from './actions';
import { useValidation } from './queries';
import { scopedPath } from './scoped-results';

function fixed(label: string, value: string | undefined, none = '-') {
  return { label, value: <ValueText kind="fixed" value={value} none={none} /> };
}

function ParentLink({ arn }: { arn: string | undefined }) {
  const follow = useFollow();
  return (
    <>
      <CopyValue label="ACME endpoint ARN" value={arn} none="-" />
      {arn && (
        <div>
          <Link href={acmeEndpointPath(arn)} onFollow={follow}>
            View ACME endpoint
          </Link>
        </div>
      )}
    </>
  );
}

function ValidationSummary({ validation }: { validation: AcmeDomainValidation }) {
  const { FailureDetails: failure } = validation;
  const dns = validation.PrevalidationDetails?.DnsPrevalidation;
  return (
    <Container
      header={
        <Header variant="h2" description="Refresh to check the validation status.">
          Details
        </Header>
      }
    >
      <KeyValuePairs
        columns={3}
        minColumnWidth={200}
        items={[
          {
            label: 'Domain name',
            value: <CopyValue label="domain name" kind="name" value={validation.DomainName} none="-" />,
          },
          fixed('Status', validation.Status),
          ...(failure === undefined
            ? []
            : [
                fixed('Failure reason', failure.Reason),
                { label: 'Failure message', value: <ValueText kind="text" value={failure.Message} none="-" /> },
              ]),
          fixed('Type', validation.PrevalidationType),
          { label: 'ARN', value: <CopyValue label="ARN" value={validation.AcmeDomainValidationArn} none="-" /> },
          { label: 'ACME endpoint', value: <ParentLink arn={validation.AcmeEndpointArn} /> },
          {
            label: 'Hosted zone ID',
            value: <CopyValue label="hosted zone ID" kind="name" value={dns?.HostedZoneId} none="Not set" />,
          },
          fixed('Exact domain', dns?.DomainScope?.ExactDomain, 'Not set'),
          fixed('Subdomains', dns?.DomainScope?.Subdomains, 'Not set'),
          fixed('Wildcards', dns?.DomainScope?.Wildcards, 'Not set'),
          fixed('Created', creationDateText(validation.CreatedAt)),
          fixed('Updated', creationDateText(validation.UpdatedAt)),
        ]}
      />
    </Container>
  );
}

function DnsRecord({ record }: { record: ResourceRecord | undefined }) {
  return (
    <Container
      header={
        <Header variant="h2" description="Returned by the emulator. Studio does not add it to a hosted zone.">
          DNS record
        </Header>
      }
    >
      {record === undefined ? (
        <Box color="inherit">No DNS record returned.</Box>
      ) : (
        <KeyValuePairs
          columns={3}
          minColumnWidth={200}
          items={[
            { label: 'Record name', value: <CopyValue label="record name" kind="name" value={record.Name} none="-" /> },
            fixed('Record type', record.Type),
            {
              label: 'Record value',
              value: <CopyValue label="record value" kind="name" value={record.Value} none="-" />,
            },
          ]}
        />
      )}
    </Container>
  );
}

function ValidationView({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const follow = useFollow();
  const read = useValidation(connection.engineOrigin, arn);
  const tags = useResourceTags(connection.engineOrigin, arn);
  const missing = read.value?.found === false;
  const validation = read.value?.found ? read.value.validation : undefined;
  // Kept once returned, so the way back leads to the endpoint when a later read no longer finds the validation.
  const [endpointArn, setEndpointArn] = useState('');
  const returned = validation?.AcmeEndpointArn;
  if (returned && returned !== endpointArn) setEndpointArn(returned);

  function handleRefresh() {
    read.refresh();
    tags.refresh();
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={handleRefresh} />
              <ValidationActions
                arn={arn}
                endpointArn={endpointArn}
                connection={connection}
                missing={missing}
                onChanged={handleRefresh}
              />
            </SpaceBetween>
          }
        >
          <NameText name={acmeValidationId(arn)} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {validation !== undefined ? (
          <SpaceBetween size="l">
            <ValidationSummary validation={validation} />
            <DnsRecord record={validation.PrevalidationDetails?.DnsPrevalidation?.ResourceRecord} />
          </SpaceBetween>
        ) : (
          <Container>
            {missing ? (
              <SpaceBetween size="s">
                <Box>The local emulator could not find this ACME domain validation.</Box>
                <Link href={scopedPath(ACME_VALIDATIONS_PATH, endpointArn)} onFollow={follow}>
                  Go to ACME domain validations
                </Link>
              </SpaceBetween>
            ) : read.failure === undefined ? (
              <StatusIndicator type="loading">Loading ACME domain validation…</StatusIndicator>
            ) : (
              <AcmReadFailure
                failure={read.failure}
                connection={connection}
                resource="ACME domain validation"
                onRetry={read.refresh}
              />
            )}
          </Container>
        )}
        {!missing && (
          <ResourceTags
            arn={arn}
            kind="ACME domain validation"
            read={tags}
            connection={connection}
            onChanged={handleRefresh}
          />
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function AcmeValidationPage({ params, connection }: ScreenPageProps) {
  useShowsResources('ACME domain validations');
  const arn = params.arn ?? '';
  return <ValidationView key={arn} arn={arn} connection={connection} />;
}
