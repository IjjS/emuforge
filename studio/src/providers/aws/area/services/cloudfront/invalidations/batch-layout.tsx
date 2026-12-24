import type { DistributionConfig } from '@aws-sdk/client-cloudfront';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { distributionModeReason, MANAGE_WITH_API } from '../detail/messages';
import { CloudFrontReadFailure } from '../list/read-failure';
import { distributionPath, DISTRIBUTIONS_PATH } from '../paths';
import type { useDistribution } from '../queries';

export function BatchHeader({
  title,
  id,
  onRefresh,
  refreshDisabled = false,
  action,
}: {
  title: string;
  id?: string | undefined;
  onRefresh: () => void;
  refreshDisabled?: boolean | undefined;
  action?: ReactNode;
}) {
  const follow = useFollow();
  return (
    <Header
      variant="h1"
      description={
        id === undefined ? undefined : (
          <>
            Distribution ID{' '}
            <Link href={distributionPath(id)} onFollow={follow}>
              <NameText name={id} />
            </Link>
          </>
        )
      }
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button iconName="refresh" ariaLabel="Refresh" onClick={onRefresh} disabled={refreshDisabled} />
          {action}
        </SpaceBetween>
      }
    >
      <NameText name={title} />
    </Header>
  );
}

export function SpecializedDistributionNotice({ config }: { config: DistributionConfig | undefined }) {
  const reason = distributionModeReason(config);
  return (
    <Alert type="info">
      <span>{MANAGE_WITH_API}</span>
      {reason && (
        <>
          <br />
          <span>{reason}</span>
        </>
      )}
    </Alert>
  );
}

export function MissingDistribution({ id }: { id: string }) {
  const follow = useFollow();
  return (
    <Container>
      <SpaceBetween size="s">
        <Box>
          Distribution <NameText name={id} /> was not found in your local emulator.
        </Box>
        <Link href={DISTRIBUTIONS_PATH} onFollow={follow}>
          Go to Distributions
        </Link>
      </SpaceBetween>
    </Container>
  );
}

export function ParentReadState({
  read,
  connection,
  id,
}: {
  read: ReturnType<typeof useDistribution>;
  connection: AreaConnection;
  id: string;
}) {
  if (read.value?.found === false) return <MissingDistribution id={id} />;
  return (
    <Container>
      {read.failure === undefined ? (
        <StatusIndicator type="loading">Loading distribution…</StatusIndicator>
      ) : (
        <CloudFrontReadFailure
          failure={read.failure}
          connection={connection}
          resource="distribution"
          onRetry={read.refresh}
        />
      )}
    </Container>
  );
}
