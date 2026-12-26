import type { AcmeEndpoint, Tag } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';

import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import { ACME_BINDINGS_PATH, acmeEndpointId, ACME_ENDPOINTS_PATH, ACME_VALIDATIONS_PATH } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { AccountsSection } from '../accounts/accounts-section';
import { useAccountListing } from '../accounts/queries';
import { withParentEndpoint } from '../shared/parent-endpoint';
import { ResourceTags, useResourceTags } from '../shared/tags';
import { EndpointActions } from './actions';
import { useAcmeEndpoint } from './queries';

function fixed(label: string, value: string | undefined) {
  return { label, value: <ValueText kind="fixed" value={value} none="-" /> };
}

function algorithmsText(algorithms: readonly string[] | undefined): string {
  return algorithms?.length ? algorithms.join(', ') : 'None set';
}

function EndpointSummary({ arn, endpoint }: { arn: string; endpoint: AcmeEndpoint }) {
  const follow = useFollow();
  const authority = endpoint.CertificateAuthority?.PublicCertificateAuthority;
  return (
    <Container
      header={<Header variant="h2">Details</Header>}
      footer={
        <SpaceBetween direction="horizontal" size="l">
          <Link href={withParentEndpoint(ACME_VALIDATIONS_PATH, arn)} onFollow={follow}>
            View domain validations
          </Link>
          <Link href={withParentEndpoint(ACME_BINDINGS_PATH, arn)} onFollow={follow}>
            View external account bindings
          </Link>
        </SpaceBetween>
      }
    >
      <KeyValuePairs
        columns={3}
        minColumnWidth={200}
        items={[
          fixed('Status', endpoint.Status),
          ...(endpoint.FailureReason === undefined
            ? []
            : [{ label: 'Failure reason', value: <ValueText kind="text" value={endpoint.FailureReason} none="-" /> }]),
          { label: 'ARN', value: <CopyValue label="ARN" value={endpoint.AcmeEndpointArn} none="-" /> },
          { label: 'Endpoint URL', value: <CopyValue label="endpoint URL" value={endpoint.EndpointUrl} none="-" /> },
          fixed('Authorization', endpoint.AuthorizationBehavior),
          fixed('Contact', endpoint.Contact),
          fixed('Certificate authority', authority && 'Public'),
          fixed('Allowed key algorithms', authority && algorithmsText(authority.AllowedKeyAlgorithms)),
          fixed('Created', creationDateText(endpoint.CreatedAt)),
          fixed('Updated', creationDateText(endpoint.UpdatedAt)),
        ]}
      />
    </Container>
  );
}

function CertificateTags({ tags }: { tags: readonly Tag[] | undefined }) {
  return (
    <Table<Tag>
      ariaLabels={{ tableLabel: 'Tags for certificates' }}
      header={
        <Header variant="h2" description="Set when the endpoint was created. They are not the endpoint's own tags.">
          Tags for certificates
        </Header>
      }
      items={tags ?? []}
      wrapLines
      empty={
        <Box textAlign="center" color="inherit">
          No tags for certificates.
        </Box>
      }
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '24ch',
          cell: ({ Key }) => <NameText name={Key} none="-" />,
        },
        { id: 'value', header: 'Value', cell: ({ Value }) => <ValueText kind="text" value={Value} none="-" /> },
      ]}
    />
  );
}

function EndpointView({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const follow = useFollow();
  const read = useAcmeEndpoint(connection.engineOrigin, arn);
  const tags = useResourceTags(connection.engineOrigin, arn);
  const accounts = useAccountListing(connection.engineOrigin, arn);
  const missing = read.value?.found === false;
  const endpoint = read.value?.found ? read.value.endpoint : undefined;

  function handleChanged() {
    read.refresh();
    tags.refresh();
  }

  function handleRefresh() {
    handleChanged();
    accounts.refreshFromStart();
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={handleRefresh} />
              <EndpointActions arn={arn} connection={connection} missing={missing} onChanged={handleChanged} />
            </SpaceBetween>
          }
        >
          <NameText name={acmeEndpointId(arn)} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {endpoint !== undefined ? (
          <EndpointSummary arn={arn} endpoint={endpoint} />
        ) : (
          <Container>
            {missing ? (
              <SpaceBetween size="s">
                <Box>The local emulator could not find this ACME endpoint.</Box>
                <Link href={ACME_ENDPOINTS_PATH} onFollow={follow}>
                  Go to ACME endpoints
                </Link>
              </SpaceBetween>
            ) : read.failure === undefined ? (
              <StatusIndicator type="loading">Loading ACME endpoint…</StatusIndicator>
            ) : (
              <AcmReadFailure
                failure={read.failure}
                connection={connection}
                resource="ACME endpoint"
                onRetry={read.refresh}
              />
            )}
          </Container>
        )}
        <AccountsSection endpointArn={arn} listing={accounts} connection={connection} missing={missing} />
        {!missing && (
          <ResourceTags arn={arn} kind="ACME endpoint" read={tags} connection={connection} onChanged={handleChanged} />
        )}
        {endpoint !== undefined && <CertificateTags tags={endpoint.CertificateTags} />}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function AcmeEndpointPage({ params, connection }: ScreenPageProps) {
  useShowsResources('ACME endpoints');
  const arn = params.arn ?? '';
  return <EndpointView key={arn} arn={arn} connection={connection} />;
}
