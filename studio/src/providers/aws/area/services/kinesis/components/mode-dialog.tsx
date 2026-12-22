import type { StreamMode } from '@aws-sdk/client-kinesis';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { modeText } from '../format';
import { UPDATE_OPERATIONS, updateStreamMode } from '../update-api';
import { StreamChangeDialog, type StreamChangeProps } from './retention-dialog';

const MODES = [
  { value: 'PROVISIONED', label: 'Provisioned', description: 'You set the number of shards.' },
  { value: 'ON_DEMAND', label: 'On-demand', description: 'The emulator sets the number of shards.' },
];

export function ModeDialog({
  arn,
  mode,
  name,
  accountLimits,
  ...dialog
}: StreamChangeProps & { arn: string; mode: StreamMode | null; accountLimits?: ReactNode }) {
  const [value, setValue] = useState(mode);

  return (
    <StreamChangeDialog
      {...dialog}
      title="Change mode"
      operation={UPDATE_OPERATIONS.updateStreamMode}
      canSave={value !== null && value !== mode}
      save={async (endpoint, signal) => {
        if (value === null) return undefined;
        await updateStreamMode(endpoint, arn, value, signal);
        return `The mode of ${name} is changing to ${modeText(value)}.`;
      }}
      fields={(pending) => (
        <SpaceBetween size="m">
          <FormField label="Capacity mode">
            <RadioGroup
              value={value}
              items={MODES.map((item) => ({ ...item, disabled: pending }))}
              onChange={({ detail }) => setValue(detail.value === 'ON_DEMAND' ? 'ON_DEMAND' : 'PROVISIONED')}
            />
          </FormField>
          {accountLimits}
        </SpaceBetween>
      )}
    />
  );
}
