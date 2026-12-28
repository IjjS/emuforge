import type { WorkGroupConfiguration } from '@aws-sdk/client-athena';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';

import { optional } from '../../../components/choice-select';
import { normalizeLineBreaks } from '../../../components/name-segment';
import { SwitchField } from '../advanced/controls';
import { unsetWithout } from '../advanced/unset';
import { RemovableTextField } from '../results/controls';
import { KeyField } from '../results/resource-fields';
import { unsetFor } from '../results/settings';
import {
  ADDITIONAL_RULE,
  CUTOFF_RULE,
  type ManagedDraft,
  type SettingsDraft,
  type SettingsErrors,
  type SwitchName,
} from './settings';

interface TextFieldProps {
  label: string;
  constraint: string;
  error: string | undefined;
  /** What the form opened with. */
  start: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}

/** A text that can hold line breaks. They are drawn as the browser has them, and a text that is not edited is kept. */
export function TextField({ label, constraint, error, start, value, onChange, rows = 2 }: TextFieldProps) {
  return (
    <FormField label={label} constraintText={constraint} {...optional({ errorText: error })}>
      <Textarea
        rows={rows}
        value={normalizeLineBreaks(value)}
        invalid={error !== undefined}
        onChange={({ detail }) => onChange(detail.value === normalizeLineBreaks(start) ? start : detail.value)}
      />
    </FormField>
  );
}

interface ManagedFieldsProps {
  saved: WorkGroupConfiguration['ManagedQueryResultsConfiguration'];
  draft: ManagedDraft;
  onChange: (draft: ManagedDraft) => void;
}

/** Managed storage, whether or not there is an output location. */
export function ManagedFields({ saved, draft, onChange }: ManagedFieldsProps) {
  const savedKey = saved?.EncryptionConfiguration?.KmsKey;
  return (
    <SpaceBetween size="l">
      <SwitchField
        label="Managed query results"
        setting="managed query results"
        value={draft.enabled}
        unset={unsetWithout(saved?.Enabled)}
        onChange={(enabled) => onChange({ ...draft, enabled })}
      />
      {draft.enabled !== undefined && (
        <KeyField
          label="Managed storage key"
          saved={savedKey}
          value={draft.key}
          unset={unsetFor(savedKey, 'managed storage key')}
          onChange={(key) => onChange({ ...draft, key })}
        />
      )}
    </SpaceBetween>
  );
}

interface SettingFieldsProps {
  /** The group's configuration as read, on an edit. */
  saved: WorkGroupConfiguration | undefined;
  draft: SettingsDraft;
  onChange: (draft: SettingsDraft) => void;
  errors: SettingsErrors;
}

/** Each switch by its label, and by its name inside a sentence. */
const SWITCHES: readonly [name: SwitchName, label: string, setting: string][] = [
  ['EnforceWorkGroupConfiguration', 'Enforce work group settings', 'enforcement of work group settings'],
  ['PublishCloudWatchMetricsEnabled', 'Publish CloudWatch metrics', 'CloudWatch metrics'],
  ['RequesterPaysEnabled', 'Requester pays', 'requester pays'],
  ['EnableMinimumEncryptionConfiguration', 'Enforce minimum encryption', 'minimum encryption'],
];

export function QueryControlFields({ saved, draft, onChange, errors }: SettingFieldsProps) {
  const { switches } = draft;
  return (
    <SpaceBetween size="l">
      <RemovableTextField
        label="Scan limit per query"
        constraint={CUTOFF_RULE}
        error={errors.cutoff}
        setting="scan limit"
        removable={saved?.BytesScannedCutoffPerQuery !== undefined}
        inputMode="numeric"
        value={draft.cutoff}
        onChange={(cutoff) => onChange({ ...draft, cutoff })}
      />
      {SWITCHES.map(([name, label, setting]) => (
        <SwitchField
          key={name}
          label={label}
          setting={setting}
          value={switches[name]}
          unset={unsetWithout(saved?.[name])}
          onChange={(value) => onChange({ ...draft, switches: { ...switches, [name]: value } })}
        />
      ))}
    </SpaceBetween>
  );
}

export function ContentFields({ saved, draft, onChange, errors }: SettingFieldsProps) {
  const savedKey = saved?.CustomerContentEncryptionConfiguration?.KmsKey;
  return (
    <SpaceBetween size="l">
      <KeyField
        label="Customer content key"
        saved={savedKey}
        value={draft.contentKey}
        unset={unsetFor(savedKey, 'customer content key')}
        onChange={(contentKey) => onChange({ ...draft, contentKey })}
      />
      <TextField
        label="Additional configuration"
        constraint={ADDITIONAL_RULE}
        error={errors.additional}
        start={saved?.AdditionalConfiguration ?? ''}
        value={draft.additional}
        onChange={(additional) => onChange({ ...draft, additional })}
      />
    </SpaceBetween>
  );
}
