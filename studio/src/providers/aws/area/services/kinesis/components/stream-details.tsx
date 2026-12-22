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
import { isActive, isInBetween, isOnDemand, modeText, statusText } from '../format';
import { SETTING_ACTIONS, settingUnavailableReason, type StreamSetting } from '../settings-state';
import {
  encryptionDetails,
  recordSizeText,
  retentionText,
  shardMetricsText,
  warmThroughputText,
} from '../stream-format';
import type { StreamDetails as Stream } from '../streams-api';

export const CONSUMERS_SECTION_ID = 'kinesis-consumers';

function fixed(value: string | number | undefined) {
  return <ValueText kind="fixed" value={value?.toString()} none="-" />;
}

interface SettingControls {
  failures: Partial<Record<StreamSetting, RequestFailure>>;
  onOpen: (setting: StreamSetting) => void;
}

function SettingValue({
  stream,
  setting,
  controls,
  children,
}: {
  stream: Stream;
  setting: StreamSetting;
  controls: SettingControls | undefined;
  children?: ReactNode;
}) {
  const failure = controls?.failures[setting];
  const unavailable = failure === undefined ? undefined : `Not implemented by the emulator (${failure.operation}).`;
  const reason = settingUnavailableReason(setting, stream) ?? unavailable;

  return (
    <SpaceBetween size="xxs">
      {children}
      {controls !== undefined && (
        <Button
          variant="inline-link"
          disabled={reason !== undefined}
          {...(reason === undefined ? {} : { disabledReason: reason })}
          onClick={() => controls.onOpen(setting)}
        >
          {SETTING_ACTIONS[setting]}
        </Button>
      )}
      {reason !== undefined && (controls !== undefined || setting === 'warm') && (
        <Box variant="span" color="text-body-secondary">
          {reason}
        </Box>
      )}
    </SpaceBetween>
  );
}

export function StreamDetails({
  stream,
  encryptionActions,
  settingControls,
}: {
  stream: Stream;
  encryptionActions?: ReactNode;
  settingControls?: SettingControls;
}) {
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
            {
              label: 'Largest record size',
              value: (
                <SettingValue stream={stream} setting="recordSize" controls={settingControls}>
                  {fixed(recordSizeText(stream.maxRecordSizeInKiB))}
                </SettingValue>
              ),
            },
            {
              label: 'Shard-level metrics',
              value: (
                <SettingValue stream={stream} setting="metrics" controls={settingControls}>
                  {fixed(shardMetricsText(stream.shardLevelMetrics))}
                </SettingValue>
              ),
            },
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
        <KeyValuePairs
          items={[
            {
              label: 'Warm throughput',
              value: (
                <SettingValue stream={stream} setting="warm" controls={settingControls}>
                  {isOnDemand(stream.mode) && (
                    <KeyValuePairs
                      columns={2}
                      items={[
                        { label: 'Current', value: fixed(warmThroughputText(stream.warmThroughput?.current)) },
                        { label: 'Target', value: fixed(warmThroughputText(stream.warmThroughput?.target)) },
                      ]}
                    />
                  )}
                </SettingValue>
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
