import type { DistributionConfig } from '@aws-sdk/client-cloudfront';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';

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

function EditReadState({ id, children }: { id: string; children: ReactNode }) {
  return (
    <ContentLayout header={<DistributionFormHeader id={id} />}>
      <Container>{children}</Container>
    </ContentLayout>
  );
}

function MissingDistribution({ id }: { id: string }) {
  const follow = useFollow();
  return (
    <EditReadState id={id}>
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

/** Reports the form once, when a read of the distribution first shows it. */
function ShownForm({ onShown, children }: { onShown: (form: HTMLElement) => void; children: ReactNode }) {
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (form.current !== null) onShown(form.current);
  }, [onShown]);
  return <div ref={form}>{children}</div>;
}

function EditConfig({
  connection,
  id,
  endpoint,
  arn,
  onShown,
  onReload,
  onRetry,
}: {
  connection: AreaConnection;
  id: string;
  endpoint: string;
  arn: string | undefined;
  onShown: (form: HTMLElement) => void;
  onReload: () => void;
  onRetry: (refresh: () => void) => void;
}) {
  const read = useDistributionConfig(endpoint, id);
  if (read.failure !== undefined) {
    return (
      <EditReadState id={id}>
        <CloudFrontReadFailure
          failure={read.failure}
          connection={connection}
          resource="distribution configuration"
          onRetry={() => onRetry(read.refresh)}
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

  return (
    <ShownForm onShown={onShown}>
      <DistributionForm connection={connection} edit={{ id, arn, config, etag, onReload }} />
    </ShownForm>
  );
}

function EditDistributionView({ connection, id }: { connection: AreaConnection; id: string }) {
  const endpoint = connection.engineOrigin;
  const read = useDistribution(endpoint, id);
  const reloading = useRef(false);

  // After an explicit reload the control that asked for it is gone. Focus that went with it moves to the area's content
  // target; focus the user has placed elsewhere since stays.
  const handleShown = useCallback((form: HTMLElement) => {
    if (!reloading.current) return;
    reloading.current = false;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const target = form.closest<HTMLElement>('.aws-area-content');
    // The target is still named by the loading state's `h1`, which is gone; the form's takes over its id.
    const name = target?.getAttribute('aria-labelledby');
    const heading = form.querySelector('h1');
    if (name && heading !== null && document.getElementById(name) === null) heading.id = name;
    target?.focus();
  }, []);

  // A failed reload ends there; its "Retry" is a read of its own.
  function handleRetry(refresh: () => void) {
    reloading.current = false;
    refresh();
  }

  if (read.failure !== undefined) {
    return (
      <EditReadState id={id}>
        <CloudFrontReadFailure
          failure={read.failure}
          connection={connection}
          resource="distribution"
          onRetry={() => handleRetry(read.refresh)}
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
      onShown={handleShown}
      onReload={() => {
        reloading.current = true;
        read.refresh();
      }}
      onRetry={handleRetry}
    />
  );
}

export function EditDistributionPage({ params, connection }: ScreenPageProps) {
  useShowsResources('distributions');
  const id = params.id ?? '';
  return <EditDistributionView key={JSON.stringify([id, connection.engineOrigin])} connection={connection} id={id} />;
}
