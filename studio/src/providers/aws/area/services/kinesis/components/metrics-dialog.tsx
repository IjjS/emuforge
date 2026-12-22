import Alert from '@cloudscape-design/components/alert';
import Checkbox from '@cloudscape-design/components/checkbox';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState, type ComponentProps } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { SETTING_ACTIONS } from '../settings-state';
import { disableShardMetrics, enableShardMetrics, SETTINGS_OPERATIONS, type ShardMetric } from '../settings-updates';
import { StreamChangeDialog, type StreamChangeProps } from './retention-dialog';
import { StreamReadFailure } from './stream-details';

const CHOICES = [
  ['IncomingBytes', 'Request a byte count for incoming data on each shard.'],
  ['IncomingRecords', 'Request a count of records written to each shard.'],
  ['IteratorAgeMilliseconds', 'Request the iterator age in milliseconds for each shard.'],
  ['OutgoingBytes', 'Request a byte count for data read from each shard.'],
  ['OutgoingRecords', 'Request a count of records read from each shard.'],
  ['ReadProvisionedThroughputExceeded', 'Request a count of reads over each shard’s throughput limit.'],
  ['WriteProvisionedThroughputExceeded', 'Request a count of writes over each shard’s throughput limit.'],
] as const satisfies readonly (readonly [ShardMetric, string])[];

const NAMES = CHOICES.map(([name]) => name);
const PARTIAL_WARNING = 'Metrics were added, but some could not be removed.';

export function MetricsDialog({
  arn,
  name,
  connection,
  current,
  unavailableReason,
  readFailure,
  reading,
  onRetry,
  onPartialSave,
  ...dialog
}: Omit<StreamChangeProps, 'endpoint'> &
  Pick<ComponentProps<typeof StreamChangeDialog>, 'onFailure'> & {
    arn: string;
    connection: AreaConnection;
    current: readonly string[] | undefined;
    unavailableReason: string | undefined;
    readFailure: RequestFailure | undefined;
    reading: boolean;
    onRetry: () => void;
    onPartialSave: (message: string) => void;
  }) {
  const [selected, setSelected] = useState(() => NAMES.filter((metric) => current?.includes(metric)));
  const [partial, setPartial] = useState(false);
  const additions = selected.filter((metric) => !current?.includes(metric));
  const removals = NAMES.filter((metric) => current?.includes(metric) && !selected.includes(metric));

  function handleChange(metric: ShardMetric, checked: boolean) {
    setSelected((choices) => (checked ? [...choices, metric] : choices.filter((choice) => choice !== metric)));
  }

  return (
    <StreamChangeDialog
      {...dialog}
      endpoint={connection.engineOrigin}
      title={SETTING_ACTIONS.metrics}
      operation={additions.length > 0 ? SETTINGS_OPERATIONS.enableMetrics : SETTINGS_OPERATIONS.disableMetrics}
      canSave={
        unavailableReason === undefined &&
        !reading &&
        current !== undefined &&
        (additions.length > 0 || removals.length > 0)
      }
      partialFailure={partial ? PARTIAL_WARNING : undefined}
      partialFailureType="warning"
      showPartialFailureReason
      save={async (endpoint, signal) => {
        setPartial(false);
        if (additions.length > 0) await enableShardMetrics(endpoint, arn, additions, signal);
        if (removals.length > 0) {
          try {
            await disableShardMetrics(endpoint, arn, removals, signal);
          } catch (error) {
            if (additions.length > 0 && !signal.aborted) {
              setPartial(true);
              onPartialSave(PARTIAL_WARNING);
            }
            throw error;
          }
        }
        return `Shard-level metrics updated for ${name}.`;
      }}
      fields={(pending) => (
        <>
          {readFailure !== undefined ? (
            <StreamReadFailure failure={readFailure} resource="stream" connection={connection} onRetry={onRetry} />
          ) : reading ? (
            <StatusIndicator type="loading">Loading stream</StatusIndicator>
          ) : (
            unavailableReason !== undefined && <Alert type="info">{unavailableReason}</Alert>
          )}
          <div role="group" aria-label="Shard-level metrics">
            <SpaceBetween size="s">
              {CHOICES.map(([metric, description]) => (
                <Checkbox
                  key={metric}
                  checked={selected.includes(metric)}
                  description={description}
                  disabled={pending}
                  onChange={({ detail }) => handleChange(metric, detail.checked)}
                >
                  {metric}
                </Checkbox>
              ))}
            </SpaceBetween>
          </div>
        </>
      )}
    />
  );
}
