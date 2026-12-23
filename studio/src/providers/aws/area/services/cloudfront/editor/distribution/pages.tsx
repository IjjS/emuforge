import type { DistributionConfig } from '@aws-sdk/client-cloudfront';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import type { ScreenPageProps } from '../../../../screens';
import { isStandardDistribution } from '../../api';
import { distributionModeReason, MANAGE_WITH_API } from '../../detail/messages';
import { CloudFrontReadFailure } from '../../list/read-failure';
import { distributionPath, DISTRIBUTIONS_PATH } from '../../paths';
import { useDistribution } from '../../queries';
import { missingSnapshotValue } from './draft';
import { DistributionForm, DistributionFormHeader } from './form';
import { useDistributionConfig } from './queries';

export function CreateDistributionPage({ connection }: ScreenPageProps) {
  useShowsResources('distributions');
  return <DistributionForm key={connection.engineOrigin} connection={connection} />;
}

function EditReadState({
  id,
  children,
  showEditGuidance,
}: {
  id: string;
  children: ReactNode;
  showEditGuidance?: boolean;
}) {
  return (
    <ContentLayout header={<DistributionFormHeader id={id} showEditGuidance={showEditGuidance} />}>
      <Container>{children}</Container>
    </ContentLayout>
  );
}

function MissingDistribution({ id }: { id: string }) {
  const follow = useFollow();
  return (
    <EditReadState id={id} showEditGuidance={false}>
      <SpaceBetween size="s">
        <Box>
          Distribution <NameText name={id} /> was not found in your local emulator.
        </Box>
        <Link href={DISTRIBUTIONS_PATH} onFollow={follow}>
          Go to Distributions
        </Link>
      </SpaceBetween>
    </EditReadState>
  );
}

function EditUnavailable({ id, children }: { id: string; children: ReactNode }) {
  const follow = useFollow();
  return (
    <EditReadState id={id}>
      <SpaceBetween size="s">
        {children}
        <Link href={distributionPath(id)} onFollow={follow}>
          Cancel
        </Link>
      </SpaceBetween>
    </EditReadState>
  );
}

function SpecializedDistribution({ id, config }: { id: string; config: DistributionConfig | undefined }) {
  const reason = distributionModeReason(config);
  return (
    <EditUnavailable id={id}>
      <Alert type="info">
        <div>{MANAGE_WITH_API}</div>
        {reason && <div>{reason}</div>}
      </Alert>
    </EditUnavailable>
  );
}

function EditConfig({
  connection,
  id,
  endpoint,
  arn,
  onReload,
}: {
  connection: AreaConnection;
  id: string;
  endpoint: string;
  arn: string | undefined;
  onReload: () => void;
}) {
  const read = useDistributionConfig(endpoint, id);
  if (read.failure !== undefined) {
    return (
      <EditReadState id={id}>
        <CloudFrontReadFailure
          failure={read.failure}
          connection={connection}
          resource="distribution configuration"
          onRetry={read.refresh}
        />
      </EditReadState>
    );
  }
  if (read.value === undefined) {
    return (
      <EditReadState id={id}>
        <StatusIndicator type="loading">Loading distribution configuration…</StatusIndicator>
      </EditReadState>
    );
  }
  if (!read.value.found) return <MissingDistribution id={id} />;

  const { config, etag } = read.value;
  if (config !== undefined && !isStandardDistribution(config)) {
    return <SpecializedDistribution id={id} config={config} />;
  }
  const missing = missingSnapshotValue(config, etag);
  if (missing !== undefined || config === undefined || etag === undefined) {
    return (
      <EditUnavailable id={id}>
        <Alert type="error">Missing required value: {missing}.</Alert>
      </EditUnavailable>
    );
  }

  return <DistributionForm connection={connection} edit={{ id, arn, config, etag, onReload }} />;
}

function EditDistributionView({ connection, id }: { connection: AreaConnection; id: string }) {
  const endpoint = connection.engineOrigin;
  const read = useDistribution(endpoint, id);
  if (read.failure !== undefined) {
    return (
      <EditReadState id={id}>
        <CloudFrontReadFailure
          failure={read.failure}
          connection={connection}
          resource="distribution"
          onRetry={read.refresh}
        />
      </EditReadState>
    );
  }
  if (read.value === undefined || endpoint === undefined) {
    return (
      <EditReadState id={id}>
        <StatusIndicator type="loading">Loading distribution…</StatusIndicator>
      </EditReadState>
    );
  }
  if (!read.value.found) return <MissingDistribution id={id} />;
  if (!read.value.standard) {
    return <SpecializedDistribution id={id} config={read.value.distribution.DistributionConfig} />;
  }
  return (
    <EditConfig
      connection={connection}
      id={id}
      endpoint={endpoint}
      arn={read.value.distribution.ARN}
      onReload={read.refresh}
    />
  );
}

export function EditDistributionPage({ params, connection }: ScreenPageProps) {
  useShowsResources('distributions');
  const id = params.id ?? '';
  return <EditDistributionView key={JSON.stringify([id, connection.engineOrigin])} connection={connection} id={id} />;
}
