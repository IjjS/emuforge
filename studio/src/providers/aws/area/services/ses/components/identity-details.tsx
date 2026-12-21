import type { GetEmailIdentityResponse, Tag } from '@aws-sdk/client-sesv2';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { creationDateText } from '../../../components/format-date';
import { ValueText } from '../../../components/value-text';
import { IdentityBoolean } from './identity-boolean';

function IdentityTags({ tags }: { tags: Tag[] }) {
  return (
    <Table
      items={tags}
      header={<Header variant="h2">Tags</Header>}
      empty={<Box textAlign="center">No tags</Box>}
      wrapLines
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '24ch',
          cell: ({ Key }) => <ValueText kind="name" value={Key} none="-" />,
        },
        { id: 'value', header: 'Value', cell: ({ Value }) => <ValueText kind="text" value={Value} none="-" /> },
      ]}
    />
  );
}

export function IdentityDetails({
  name,
  identity,
  settingsActions,
  dkimActions,
}: {
  name: string;
  identity: GetEmailIdentityResponse;
  settingsActions?: ReactNode;
  dkimActions?: ReactNode;
}) {
  const dkim = identity.DkimAttributes;
  const mailFrom = identity.MailFromAttributes;
  const verification = identity.VerificationInfo;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Verification</Header>}>
        <KeyValuePairs
          columns={2}
          minColumnWidth={220}
          items={[
            { label: 'Identity', value: <CopyValue label="Identity" value={name} kind="name" /> },
            { label: 'Type', value: <ValueText kind="fixed" value={identity.IdentityType} none="-" /> },
            {
              label: 'Verification status',
              value: <ValueText kind="fixed" value={identity.VerificationStatus} none="-" />,
            },
            {
              label: 'Verified for sending',
              value: <IdentityBoolean value={identity.VerifiedForSendingStatus} />,
            },
            {
              label: 'Last checked',
              value: <ValueText kind="fixed" value={creationDateText(verification?.LastCheckedTimestamp)} />,
            },
            {
              label: 'Last successful check',
              value: <ValueText kind="fixed" value={creationDateText(verification?.LastSuccessTimestamp)} />,
            },
            {
              label: 'Verification error',
              value: <ValueText kind="text" value={verification?.ErrorType} none="-" />,
            },
          ]}
        />
      </Container>
      <Container
        header={
          <Header variant="h2" actions={settingsActions}>
            Settings
          </Header>
        }
      >
        <KeyValuePairs
          columns={2}
          minColumnWidth={220}
          items={[
            {
              label: 'Feedback forwarding',
              value: <IdentityBoolean value={identity.FeedbackForwardingStatus} setting />,
            },
            {
              label: 'Default configuration set',
              value: (
                <CopyValue
                  label="Default configuration set"
                  value={identity.ConfigurationSetName}
                  kind="name"
                  none="-"
                />
              ),
            },
          ]}
        />
      </Container>
      <Container
        header={
          <Header variant="h2" actions={dkimActions}>
            DKIM
          </Header>
        }
      >
        <KeyValuePairs
          columns={2}
          minColumnWidth={220}
          items={[
            { label: 'DKIM signing', value: <IdentityBoolean value={dkim?.SigningEnabled} setting /> },
            { label: 'Signing status', value: <ValueText kind="fixed" value={dkim?.Status} none="-" /> },
            {
              label: 'Signing origin',
              value: <ValueText kind="fixed" value={dkim?.SigningAttributesOrigin} none="-" />,
            },
            {
              label: 'Current key length',
              value: <ValueText kind="fixed" value={dkim?.CurrentSigningKeyLength} none="-" />,
            },
            {
              label: 'Next key length',
              value: <ValueText kind="fixed" value={dkim?.NextSigningKeyLength} none="-" />,
            },
            {
              label: 'Signing hosted zone',
              value: <CopyValue label="Signing hosted zone" value={dkim?.SigningHostedZone} kind="name" none="-" />,
            },
          ]}
        />
        <Box margin={{ top: 'm' }}>
          <KeyValuePairs
            items={[
              {
                label: 'DKIM tokens',
                value:
                  dkim?.Tokens === undefined || dkim.Tokens.length === 0 ? (
                    '-'
                  ) : (
                    <SpaceBetween size="xxs">
                      {dkim.Tokens.map((token, index) => (
                        <CopyValue
                          key={index}
                          label={`DKIM token ${String(index + 1)}`}
                          value={token}
                          kind="name"
                          none="-"
                        />
                      ))}
                    </SpaceBetween>
                  ),
              },
            ]}
          />
        </Box>
      </Container>
      <Container header={<Header variant="h2">MAIL FROM</Header>}>
        <KeyValuePairs
          columns={2}
          minColumnWidth={220}
          items={[
            {
              label: 'MAIL FROM domain',
              value: <CopyValue label="MAIL FROM domain" value={mailFrom?.MailFromDomain} kind="name" none="-" />,
            },
            {
              label: 'MAIL FROM status',
              value: <ValueText kind="fixed" value={mailFrom?.MailFromDomainStatus} none="-" />,
            },
            {
              label: 'MX failure behavior',
              value: <ValueText kind="fixed" value={mailFrom?.BehaviorOnMxFailure} none="-" />,
            },
          ]}
        />
      </Container>
      <IdentityTags tags={identity.Tags ?? []} />
    </SpaceBetween>
  );
}
