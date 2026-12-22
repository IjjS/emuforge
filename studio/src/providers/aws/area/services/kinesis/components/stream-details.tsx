import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { isActive, isInBetween, modeText, statusText } from '../format';
import { encryptionDetails, recordSizeText, retentionText, shardMetricsText } from '../stream-format';
import type { StreamDetails as Stream } from '../streams-api';

export const CONSUMERS_SECTION_ID = 'kinesis-consumers';

function fixed(value: string | number | undefined) {
  return <ValueText kind="fixed" value={value?.toString()} none="-" />;
}

export function StreamDetails({ stream, encryptionActions }: { stream: Stream; encryptionActions?: ReactNode }) {
  const { status, consumerCount } = stream;
  const encryption = encryptionDetails(stream.encryptionType, stream.keyId);
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <SpaceBetween size="m">
        <KeyValuePairs items={[{ label: 'ARN', value: <CopyValue label="ARN" value={stream.arn} none="-" /> }]} />
        <KeyValuePairs
          columns={3}
          items={[
            {
              label: 'Status',
              value:
                isActive(status) || isInBetween(status) ? (
                  <StatusIndicator type={isActive(status) ? 'success' : 'in-progress'}>
                    {statusText(status)}
                  </StatusIndicator>
                ) : (
                  fixed(statusText(status))
                ),
            },
            { label: 'Capacity mode', value: fixed(modeText(stream.mode)) },
            { label: 'Open shards', value: fixed(stream.openShardCount) },
            { label: 'Retention', value: fixed(retentionText(stream.retentionHours)) },
            { label: 'Created', value: fixed(creationDateText(stream.createdAt)) },
            {
              label: 'Consumers',
              value:
                consumerCount === undefined ? (
                  fixed(consumerCount)
                ) : (
                  <Link
                    href={`#${CONSUMERS_SECTION_ID}`}
                    ariaLabel={`View Consumers section (${String(consumerCount)})`}
                    onFollow={(event) => {
                      const heading = document.getElementById(CONSUMERS_SECTION_ID);
                      if (heading === null) return;
                      event.preventDefault();
                      heading.focus({ preventScroll: true });
                      // Center the heading so the sticky breadcrumbs cannot cover the focused target.
                      heading.scrollIntoView({ block: 'center', behavior: 'instant' });
                    }}
                  >
                    {fixed(consumerCount)}
                  </Link>
                ),
            },
            { label: 'Largest record size', value: fixed(recordSizeText(stream.maxRecordSizeInKiB)) },
            { label: 'Shard-level metrics', value: fixed(shardMetricsText(stream.shardLevelMetrics)) },
            {
              label: 'Encryption',
              value: (
                <SpaceBetween size="xxs">
                  {fixed(encryption.label)}
                  {encryption.key !== undefined && <CopyValue label="key ID" value={encryption.key} />}
                  {encryptionActions}
                </SpaceBetween>
              ),
            },
          ]}
        />
      </SpaceBetween>
    </Container>
  );
}

export function StreamReadFailure({
  failure,
  connection,
  resource,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: string;
  onRetry: () => void;
}) {
  const follow = useFollow();
  const state = readFailureState(failure, connection, resource);
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="s">
        <div role="alert">
          <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
          {state.detail !== undefined && (
            <Box variant="p" color="inherit">
              {state.detail}
            </Box>
          )}
        </div>
        {state.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
        <Button onClick={onRetry}>Try again</Button>
      </SpaceBetween>
    </Box>
  );
}
