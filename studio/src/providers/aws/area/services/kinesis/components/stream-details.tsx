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
import type { useStreamPropertyEdits } from '../pages/settings-changes';
import {
  SETTING_ACTIONS,
  STREAM_PROPERTY_ACTIONS,
  settingUnavailableReason,
  type StreamProperty,
  type StreamSetting,
} from '../settings-state';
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

interface EditControl {
  label: string;
  onOpen: () => void;
}

function SettingValue({
  action,
  reason,
  children,
}: {
  action?: EditControl | undefined;
  reason?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <SpaceBetween size="xxs">
      {children}
      {action !== undefined && (
        <Button
          variant="inline-link"
          disabled={reason !== undefined}
          {...(reason === undefined ? {} : { disabledReason: reason })}
          onClick={action.onOpen}
        >
          {fixed(action.label)}
        </Button>
      )}
      {reason !== undefined && (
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
  propertyEdits,
  settingControls,
}: {
  stream: Stream;
  encryptionActions?: ReactNode;
  propertyEdits?: Pick<ReturnType<typeof useStreamPropertyEdits>, 'reasons' | 'open'>;
  settingControls?: SettingControls;
}) {
  const { status, consumerCount } = stream;
  const encryption = encryptionDetails(stream.encryptionType, stream.keyId);

  function propertyControl(property: StreamProperty) {
    if (propertyEdits === undefined) return {};
    return {
      action: { label: STREAM_PROPERTY_ACTIONS[property], onOpen: () => propertyEdits.open(property) },
      reason: propertyEdits.reasons[property],
    };
  }

  function settingControl(setting: StreamSetting) {
    const reason = settingUnavailableReason(setting, stream);
    if (settingControls === undefined) return setting === 'warm' ? { reason } : {};
    const failure = settingControls.failures[setting];
    const unavailable = failure === undefined ? undefined : `Not implemented by the emulator (${failure.operation}).`;
    return {
      action: { label: SETTING_ACTIONS[setting], onOpen: () => settingControls.onOpen(setting) },
      reason: reason ?? unavailable,
    };
  }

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
          ]}
        />
        <SpaceBetween size="s">
          <Header variant="h3">Settings</Header>
          <KeyValuePairs
            columns={3}
            items={[
              {
                label: 'Capacity mode',
                value: <SettingValue {...propertyControl('mode')}>{fixed(modeText(stream.mode))}</SettingValue>,
              },
              {
                label: 'Open shards',
                value: <SettingValue {...propertyControl('shards')}>{fixed(stream.openShardCount)}</SettingValue>,
              },
              {
                label: 'Warm throughput',
                value: (
                  <SettingValue {...settingControl('warm')}>
                    {isOnDemand(stream.mode) && (
                      <SpaceBetween direction="horizontal" size="xs">
                        <Box variant="span">
                          <span>Current</span> {fixed(warmThroughputText(stream.warmThroughput?.current))}
                        </Box>
                        <Box variant="span">
                          <span>Target</span> {fixed(warmThroughputText(stream.warmThroughput?.target))}
                        </Box>
                      </SpaceBetween>
                    )}
                  </SettingValue>
                ),
              },
              {
                label: 'Retention',
                value: (
                  <SettingValue {...propertyControl('retention')}>
                    {fixed(retentionText(stream.retentionHours))}
                  </SettingValue>
                ),
              },
              {
                label: 'Largest record size',
                value: (
                  <SettingValue {...settingControl('recordSize')}>
                    {fixed(recordSizeText(stream.maxRecordSizeInKiB))}
                  </SettingValue>
                ),
              },
              {
                label: 'Encryption',
                value: (
                  <SettingValue>
                    {fixed(encryption.label)}
                    {encryption.key !== undefined && <CopyValue label="key ID" value={encryption.key} />}
                    {encryptionActions}
                  </SettingValue>
                ),
              },
            ]}
          />
          <KeyValuePairs
            items={[
              {
                label: 'Shard-level metrics',
                value: (
                  <SettingValue {...settingControl('metrics')}>
                    <ValueText kind="name" value={shardMetricsText(stream.shardLevelMetrics)} />
                  </SettingValue>
                ),
              },
            ]}
          />
        </SpaceBetween>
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
