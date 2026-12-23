import type { Invalidation } from '@aws-sdk/client-cloudfront';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { CloudFrontReadFailure } from '../list/read-failure';
import { invalidationsPath } from '../paths';
import { useDistribution } from '../queries';
import { BatchHeader, MissingDistribution, ParentReadState } from './batch-layout';
import { useInvalidation } from './queries';

function MissingBatch({ id, batch }: { id: string; batch: string }) {
  const follow = useFollow();
  return (
    <Container>
      <SpaceBetween size="s">
        <Box>
          Invalidation <NameText name={batch} /> was not found in your local emulator.
        </Box>
        <Link href={invalidationsPath(id)} onFollow={follow}>
          Go to Invalidations
        </Link>
      </SpaceBetween>
    </Container>
  );
}

function BatchValues({ id, invalidation }: { id: string; invalidation: Invalidation }) {
  const batch = invalidation.InvalidationBatch;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Details</Header>}>
        <KeyValuePairs
          columns={3}
          minColumnWidth={256}
          items={[
            { label: 'ID', value: <CopyValue label="ID" kind="name" value={invalidation.Id} none="-" /> },
            { label: 'Distribution ID', value: <CopyValue label="distribution ID" kind="name" value={id} /> },
            {
              label: 'Created',
              value: <ValueText kind="fixed" value={creationDateText(invalidation.CreateTime)} />,
            },
            { label: 'Status', value: <ValueText kind="fixed" value={invalidation.Status} none="-" /> },
            {
              label: 'Caller reference',
              value: <CopyValue label="caller reference" kind="name" value={batch?.CallerReference} none="-" />,
            },
            { label: 'Path count', value: batch?.Paths?.Quantity ?? '-' },
          ]}
        />
      </Container>
      <Container header={<Header variant="h2">Paths</Header>}>
        {batch?.Paths?.Items?.length ? (
          <ol>
            {batch.Paths.Items.map((path, index) => (
              <li key={index}>
                <ValueText kind="text" value={path} none="-" />
              </li>
            ))}
          </ol>
        ) : (
          '-'
        )}
      </Container>
    </SpaceBetween>
  );
}

function BatchView({ id, batch, connection }: { id: string; batch: string; connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const parent = useDistribution(endpoint, id);
  const read = useInvalidation(endpoint, id, batch);

  function handleRefresh() {
    parent.refresh();
    read.refresh();
  }

  let content;
  if (!parent.value?.found) {
    content = <ParentReadState read={parent} id={id} connection={connection} />;
  } else if (read.parentMissing) {
    content = <MissingDistribution id={id} />;
  } else if (read.failure !== undefined) {
    content = (
      <Container>
        <CloudFrontReadFailure
          failure={read.failure}
          connection={connection}
          resource="invalidation"
          onRetry={read.refresh}
        />
      </Container>
    );
  } else if (read.value === undefined) {
    content = (
      <Container>
        <StatusIndicator type="loading">Loading invalidation…</StatusIndicator>
      </Container>
    );
  } else if (!read.value.found) {
    content = <MissingBatch id={id} batch={batch} />;
  } else {
    content = <BatchValues id={id} invalidation={read.value.invalidation} />;
  }

  return (
    <ContentLayout
      header={
        <BatchHeader
          title={batch}
          id={parent.value?.found === false || read.parentMissing ? undefined : id}
          onRefresh={handleRefresh}
          refreshDisabled={parent.failure?.kind === 'not-implemented' || read.failure?.kind === 'not-implemented'}
        />
      }
    >
      {content}
    </ContentLayout>
  );
}

export function InvalidationPage({ params, connection }: ScreenPageProps) {
  useShowsResources('invalidations');
  const id = params.id ?? '';
  const batch = params.batch ?? '';
  return (
    <BatchView
      key={JSON.stringify([id, batch, connection.engineOrigin])}
      id={id}
      batch={batch}
      connection={connection}
    />
  );
}
