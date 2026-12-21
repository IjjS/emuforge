import type { GetEmailIdentityResponse } from '@aws-sdk/client-sesv2';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import type { useEmailIdentity } from '../queries';
import {
  putEmailIdentityConfigurationSetAttributes,
  putEmailIdentityDkimAttributes,
  putEmailIdentityFeedbackAttributes,
  SETTINGS_OPERATIONS,
} from '../settings-api';
import { ConfigurationSetField } from './configuration-set-field';
import { IdentityReadFailure } from './identity-read-failure';
import { useSettingsWrite } from './settings';

export type EditSetting = 'feedback' | 'dkim' | 'configurationSet';

const FIELDS = {
  feedback: { label: 'Feedback forwarding', subject: 'feedback forwarding' },
  dkim: { label: 'DKIM signing', subject: 'DKIM signing' },
  configurationSet: { label: 'Default configuration set', subject: 'default configuration set' },
} as const;

interface EditSettingDialogProps {
  connection: AreaConnection;
  name: string;
  setting: EditSetting;
  reading: ReturnType<typeof useEmailIdentity>;
  onSaved: (label: string) => void;
  onUnavailable: () => void;
  onDismiss: () => void;
}

function BooleanField({
  setting,
  value,
  pending,
  onChange,
}: {
  setting: 'feedback' | 'dkim';
  value: boolean;
  pending: boolean;
  onChange: (value: boolean) => void;
}) {
  const { label, subject } = FIELDS[setting];
  const options = [
    { label: 'Enabled', value: 'true', description: `Turn on ${subject} for this identity.` },
    { label: 'Disabled', value: 'false', description: `Turn off ${subject} for this identity.` },
  ] as const;
  return (
    <FormField label={label}>
      <Select
        selectedOption={value ? options[0] : options[1]}
        options={options}
        disabled={pending}
        onChange={({ detail }) => onChange(detail.selectedOption.value === 'true')}
      />
    </FormField>
  );
}

function initialValue(setting: EditSetting, identity: GetEmailIdentityResponse | undefined) {
  switch (setting) {
    case 'feedback':
      return identity?.FeedbackForwardingStatus;
    case 'dkim':
      return identity?.DkimAttributes?.SigningEnabled;
    case 'configurationSet':
      return identity?.ConfigurationSetName;
  }
}

type Choice = boolean | string | undefined;

export function EditSettingDialog({
  connection,
  name,
  setting,
  reading,
  onSaved,
  onUnavailable,
  onDismiss,
}: EditSettingDialogProps) {
  const { label, subject } = FIELDS[setting];
  const identity = reading.value?.found === true ? reading.value.identity : undefined;
  const start = initialValue(setting, identity);
  const [choice, setChoice] = useState<{ value: Choice }>();
  const value = choice === undefined ? start : choice.value;
  const write = useSettingsWrite(
    connection.engineOrigin,
    SETTINGS_OPERATIONS[setting],
    `Could not update ${setting === 'configurationSet' ? 'the ' : ''}${subject}`,
    () => onSaved(label),
    onUnavailable,
  );
  const changed = identity !== undefined && value !== start;
  const disabled = !changed || write.unavailable;
  const canEdit = identity !== undefined && (setting === 'configurationSet' || typeof start === 'boolean');
  const disabledReason = canEdit && !changed && !write.unavailable ? 'Change the setting to save.' : undefined;

  function handleDismiss() {
    if (!write.inFlight.current) onDismiss();
  }

  function handleSave() {
    if (disabled) return;
    if (setting === 'configurationSet' && typeof value !== 'boolean') {
      void write.run((endpoint, signal) => putEmailIdentityConfigurationSetAttributes(endpoint, name, value, signal));
    } else if (typeof value === 'boolean') {
      const save = setting === 'feedback' ? putEmailIdentityFeedbackAttributes : putEmailIdentityDkimAttributes;
      void write.run((endpoint, signal) => save(endpoint, name, value, signal));
    }
  }

  let field;
  if (reading.loading) {
    field = <StatusIndicator type="loading">Loading email identity</StatusIndicator>;
  } else if (reading.failure !== undefined) {
    field = (
      <IdentityReadFailure
        failure={reading.failure}
        connection={connection}
        resource="email identity"
        onRetry={reading.refresh}
      />
    );
  } else if (identity === undefined) {
    field = (
      <Box>
        Email identity <NameText name={name} /> was not found.
      </Box>
    );
  } else if (setting === 'configurationSet') {
    field = (
      <ConfigurationSetField
        connection={connection}
        mode="edit"
        value={typeof value === 'string' ? value : undefined}
        start={identity.ConfigurationSetName}
        held={write.pending ? 'Saving changes' : undefined}
        onChange={(next) => setChoice({ value: next })}
      />
    );
  } else if (typeof value === 'boolean') {
    field = (
      <BooleanField
        setting={setting}
        value={value}
        pending={write.pending}
        onChange={(next) => setChoice({ value: next })}
      />
    );
  } else {
    field = <Box>This setting is unavailable.</Box>;
  }

  return (
    <AreaModal
      visible
      header={`Edit ${subject}`}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={write.pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={write.pending}
              disabled={disabled}
              disabledReason={disabledReason}
              onClick={handleSave}
            >
              Save changes
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {field}
        {write.feedback}
      </SpaceBetween>
    </AreaModal>
  );
}
