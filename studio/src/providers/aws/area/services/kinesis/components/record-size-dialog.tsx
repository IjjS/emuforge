import Alert from '@cloudscape-design/components/alert';
import { useState, type ComponentProps } from 'react';

import { SETTING_ACTIONS } from '../settings-state';
import { SETTINGS_OPERATIONS, updateMaxRecordSize } from '../settings-updates';
import { ChangeNumberField, StreamChangeDialog, type StreamChangeProps } from './retention-dialog';

export function RecordSizeDialog({
  arn,
  name,
  size,
  unavailableReason,
  ...dialog
}: StreamChangeProps &
  Pick<ComponentProps<typeof StreamChangeDialog>, 'onFailure'> & {
    arn: string;
    size: number;
    unavailableReason: string | undefined;
  }) {
  const [value, setValue] = useState(String(size));
  const next = Number(value);
  const valid = /^\d+$/.test(value) && next >= 1024 && next <= 10240;

  return (
    <StreamChangeDialog
      {...dialog}
      title={SETTING_ACTIONS.recordSize}
      operation={SETTINGS_OPERATIONS.recordSize}
      canSave={unavailableReason === undefined && valid && next !== size}
      save={async (endpoint, signal) => {
        await updateMaxRecordSize(endpoint, arn, next, signal);
        return `Largest record size updated for ${name}.`;
      }}
      fields={(pending) => (
        <>
          {unavailableReason !== undefined && <Alert type="info">{unavailableReason}</Alert>}
          <ChangeNumberField
            label="Largest record size (KiB)"
            rule="Whole number from 1024 to 10240."
            error="Enter a whole number from 1024 to 10240 KiB."
            value={value}
            invalid={!valid}
            pending={pending}
            onChange={setValue}
          />
        </>
      )}
    />
  );
}
