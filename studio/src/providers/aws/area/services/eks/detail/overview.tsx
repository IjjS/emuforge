import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { DateText, NONE } from '../activity/parts';
import type { ClusterRecord } from '../requests/clusters';
import type { RegisteredCluster } from '../requests/readings';
import { IDENTITY_COLUMNS } from './columns';
import { ClusterStatusText, FixedText } from './values';

/** What identifies a managed cluster, and where it stands. */
export function ManagedOverview({ cluster }: { cluster: ClusterRecord }) {
  const signer = cluster.certificateAuthority?.active;
  return (
    <Container header={<Header variant="h2">Overview</Header>}>
      <KeyValuePairs
        {...IDENTITY_COLUMNS}
        items={[
          { label: 'Status', value: <ClusterStatusText status={cluster.status} /> },
          { label: 'Kubernetes version', value: <FixedText value={cluster.version} /> },
          { label: 'Platform version', value: <FixedText value={cluster.platformVersion} /> },
          { label: 'Created', value: <DateText date={cluster.createdAt} /> },
          { label: 'Cluster ARN', value: <CopyValue label="Cluster ARN" value={cluster.arn} none={NONE} /> },
          {
            label: 'Cluster role ARN',
            value: <CopyValue label="Cluster role ARN" value={cluster.roleArn} none={NONE} />,
          },
          {
            label: 'API server endpoint',
            value: <CopyValue label="API server endpoint" value={cluster.endpoint} none={NONE} />,
          },
          {
            label: 'OIDC issuer',
            value: <CopyValue label="OIDC issuer" value={cluster.identity?.oidc?.issuer} none={NONE} />,
          },
          {
            label: 'Active signer ID',
            value: <CopyValue label="Active signer ID" kind="name" value={signer?.id} none={NONE} />,
          },
          { label: 'Signer activated by', value: <FixedText value={signer?.activatedBy} /> },
        ]}
      />
    </Container>
  );
}

/** The ID as the emulator returned it, drawn only while asked for. */
function ActivationId({ id }: { id: string | undefined }) {
  const [shown, setShown] = useState(false);
  if (!id) return <>{NONE}</>;
  return (
    <SpaceBetween size="xxs">
      {shown && <CopyValue label="Activation ID" kind="name" value={id} />}
      <Button variant="inline-link" onClick={() => setShown(!shown)}>
        {shown ? 'Hide activation ID' : 'Show activation ID'}
      </Button>
    </SpaceBetween>
  );
}

/** What a registration holds: the connector, and none of the settings of a managed cluster. */
export function RegistrationOverview({ cluster }: { cluster: RegisteredCluster }) {
  const { provider, roleArn, activationExpiry, activationId } = cluster.connectorConfig;
  return (
    <Container
      header={
        <Header variant="h2" description="Studio does not connect to this cluster.">
          Registration
        </Header>
      }
    >
      <KeyValuePairs
        {...IDENTITY_COLUMNS}
        items={[
          { label: 'Status', value: <ClusterStatusText status={cluster.status} /> },
          { label: 'Provider', value: <FixedText value={provider} /> },
          { label: 'Created', value: <DateText date={cluster.createdAt} /> },
          { label: 'Cluster ARN', value: <CopyValue label="Cluster ARN" value={cluster.arn} none={NONE} /> },
          {
            label: 'Connector role ARN',
            value: <CopyValue label="Connector role ARN" value={roleArn} none={NONE} />,
          },
          { label: 'Activation expires', value: <DateText date={activationExpiry} /> },
          { label: 'Activation ID', value: <ActivationId id={activationId} /> },
        ]}
      />
    </Container>
  );
}
