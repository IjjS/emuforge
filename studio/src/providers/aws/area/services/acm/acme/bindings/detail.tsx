import type { AcmeExternalAccountBinding } from '@aws-sdk/client-acm';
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
import { ACME_BINDINGS_PATH, acmeBindingId, acmeEndpointPath } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { ResourceTags, useResourceTags } from '../shared/tags';
import { scopedPath } from '../validations/scoped-results';
import { BindingActions } from './actions';
import { BINDING_OPERATIONS } from './api';
import { CredentialsSection } from './credentials';
import { useBinding } from './queries';

function date(label: string, value: Date | undefined) {
  return { label, value: <ValueText kind="fixed" value={creationDateText(value)} /> };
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

function BindingSummary({ binding }: { binding: AcmeExternalAccountBinding }) {
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={3}
        minColumnWidth={200}
        items={[
          { label: 'ARN', value: <CopyValue label="ARN" value={binding.AcmeExternalAccountBindingArn} none="-" /> },
          { label: 'ACME endpoint', value: <ParentLink arn={binding.AcmeEndpointArn} /> },
          { label: 'Role ARN', value: <CopyValue label="role ARN" value={binding.RoleArn} none="-" /> },
          date('Expires', binding.ExpiresAt),
          date('Revoked', binding.RevokedAt),
          date('Last used', binding.LastUsedAt),
          date('Created', binding.CreatedAt),
          date('Updated', binding.UpdatedAt),
        ]}
      />
    </Container>
  );
}

function BindingView({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const follow = useFollow();
  const read = useBinding(connection.engineOrigin, arn);
  const tags = useResourceTags(connection.engineOrigin, arn);
  const [credentialsUnsupported, setCredentialsUnsupported] = useState(false);
  const missing = read.value?.found === false;
  const binding = read.value?.found ? read.value.binding : undefined;
  const revoked = binding?.RevokedAt !== undefined;
  // Kept once returned, so the way back leads to the endpoint when a later read no longer finds the binding.
  const [endpointArn, setEndpointArn] = useState('');
  const returned = binding?.AcmeEndpointArn;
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
              <BindingActions
                arn={arn}
                endpointArn={endpointArn}
                connection={connection}
                missing={missing}
                revoked={revoked}
                onChanged={handleRefresh}
              />
            </SpaceBetween>
          }
        >
          <NameText name={acmeBindingId(arn)} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {binding !== undefined ? (
          <BindingSummary binding={binding} />
        ) : (
          <Container>
            {missing ? (
              <SpaceBetween size="s">
                <Box>The local emulator could not find this ACME external account binding.</Box>
                <Link href={scopedPath(ACME_BINDINGS_PATH, endpointArn)} onFollow={follow}>
                  Go to ACME external account bindings
                </Link>
              </SpaceBetween>
            ) : read.failure === undefined ? (
              <StatusIndicator type="loading">Loading ACME external account binding…</StatusIndicator>
            ) : (
              <AcmReadFailure
                failure={read.failure}
                connection={connection}
                resource="ACME external account binding"
                onRetry={read.refresh}
              />
            )}
          </Container>
        )}
        {/* It goes with every read of the binding, so what was shown never outlives a revocation or a Refresh. */}
        {binding !== undefined && (
          <CredentialsSection
            arn={arn}
            connection={connection}
            revoked={revoked}
            unavailable={
              credentialsUnsupported
                ? `${BINDING_OPERATIONS.credentials} is not implemented by the emulator.`
                : undefined
            }
            onUnsupported={() => setCredentialsUnsupported(true)}
          />
        )}
        {!missing && (
          <ResourceTags
            arn={arn}
            kind="ACME external account binding"
            read={tags}
            connection={connection}
            onChanged={handleRefresh}
          />
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function AcmeBindingPage({ params, connection }: ScreenPageProps) {
  useShowsResources('ACME external account bindings');
  const arn = params.arn ?? '';
  return <BindingView key={arn} arn={arn} connection={connection} />;
}
