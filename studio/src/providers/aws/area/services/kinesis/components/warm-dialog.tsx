import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState, type ComponentProps } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { useWarmAccountSettings } from '../queries';
import { SETTING_ACTIONS } from '../settings-state';
import { allowsWarmThroughput, SETTINGS_OPERATIONS, updateWarmThroughput } from '../settings-updates';
import { ChangeNumberField, StreamChangeDialog, type StreamChangeProps } from './retention-dialog';
import { StreamReadFailure } from './stream-details';

export function WarmDialog({
  arn,
  name,
  connection,
  target,
  unavailableReason,
  onLookupUnavailable,
  onDismiss,
  ...dialog
}: Omit<StreamChangeProps, 'endpoint'> &
  Pick<ComponentProps<typeof StreamChangeDialog>, 'onFailure'> & {
    arn: string;
    connection: AreaConnection;
    target: number;
    unavailableReason: string | undefined;
    onLookupUnavailable: (failure: RequestFailure) => void;
  }) {
  const account = useWarmAccountSettings(connection.engineOrigin);
  const [checkAgainRequested, setCheckAgainRequested] = useState(false);
  const checkingAgain = checkAgainRequested && account.loading;
  const commitmentRead = !account.loading && account.failure === undefined;
  const eligible = commitmentRead && allowsWarmThroughput(account.status);
  const commitmentDisabled = commitmentRead && account.status === 'DISABLED';
  const [value, setValue] = useState(String(target));
  const next = Number(value);
  const valid = /^\d+$/.test(value) && Number.isInteger(next);
  const checkingMessage = (
    <StatusIndicator type="loading">Checking minimum throughput billing commitment</StatusIndicator>
  );

  function handleCheckAgain() {
    setCheckAgainRequested(true);
    account.retry();
  }

  function handleDismiss() {
    if (account.failure?.kind === 'not-implemented') onLookupUnavailable(account.failure);
    onDismiss();
  }

  return (
    <StreamChangeDialog
      {...dialog}
      endpoint={connection.engineOrigin}
      onDismiss={handleDismiss}
      title={SETTING_ACTIONS.warm}
      operation={SETTINGS_OPERATIONS.warmThroughput}
      canSave={eligible && unavailableReason === undefined && valid && next !== target}
      save={async (endpoint, signal) => {
        await updateWarmThroughput(endpoint, arn, next, signal);
        return `Warm throughput change requested for ${name}.`;
      }}
      fields={(pending) => (
        <>
          {unavailableReason !== undefined && <Alert type="info">{unavailableReason}</Alert>}
          {checkingAgain || commitmentDisabled ? (
            <Alert
              type="info"
              action={
                <Button formAction="none" loading={checkingAgain} onClick={handleCheckAgain}>
                  Check again
                </Button>
              }
            >
              <div>Changing warm throughput requires a minimum throughput billing commitment.</div>
              <div>The commitment is set outside this form.</div>
              {checkingAgain
                ? checkingMessage
                : checkAgainRequested && <div role="status">No commitment was found on this check.</div>}
            </Alert>
          ) : account.loading ? (
            checkingMessage
          ) : account.failure !== undefined ? (
            <StreamReadFailure
              failure={account.failure}
              connection={connection}
              resource="minimum throughput billing commitment"
              onRetry={account.retry}
            />
          ) : eligible ? (
            <ChangeNumberField
              label="Target throughput (MiB/s)"
              rule="Whole number of 0 or more."
              error="Enter a whole number of 0 or more."
              value={value}
              invalid={!valid}
              pending={pending}
              onChange={setValue}
            />
          ) : (
            <Alert type="info">Could not confirm the minimum throughput billing commitment.</Alert>
          )}
        </>
      )}
    />
  );
}
