import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { useHeldChoice } from '../../../../components/held-choice';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { HeldChoiceSource } from '../../choices/sources';
import { FixedField } from '../origins/fields';
import { newRow, type Row } from './behavior-draft';
import { settings } from './fixed-options';

interface Field {
  label: string;
  error: string | undefined;
}

export function BooleanField({
  label,
  setting,
  value,
  optional,
  error,
  onChange,
}: Field & {
  setting: string;
  value: boolean | undefined;
  optional?: boolean;
  onChange: (value: boolean | undefined) => void;
}) {
  return (
    <FixedField
      label={label}
      options={settings(['true', 'false'] as const, setting)}
      value={value === undefined ? undefined : value ? 'true' : 'false'}
      optional={optional ?? true}
      error={error}
      onChange={(next) => onChange(next === undefined ? undefined : next === 'true')}
    />
  );
}

export function HeldBehaviorField({
  label,
  connection,
  source,
  value,
  error,
  optional,
  lockedBy,
  onChange,
}: Field & {
  connection: AreaConnection;
  source: HeldChoiceSource;
  value: string | undefined;
  optional?: boolean;
  lockedBy?: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const [chosen, setChosen] = useState<ChoiceOption>();
  const selected = value === undefined ? undefined : chosen?.value === value ? chosen : { value, label: value };
  const tracked = useHeldChoice(source, selected, selected, (a, b) => a.value === b.value);
  return (
    <FormField
      label={label}
      errorText={error}
      constraintText={lockedBy === undefined ? undefined : `Choose ${lockedBy} first.`}
    >
      <ChoiceSelect
        ariaLabel={label}
        connection={connection}
        source={tracked}
        things={source.things}
        none={source.none}
        value={selected}
        placeholder={`Choose ${label.toLowerCase()}`}
        fixed={optional ? 'Not set' : undefined}
        fixedDescription={optional ? 'Leaves this setting out of the request.' : undefined}
        invalid={Boolean(error)}
        lockedBy={lockedBy}
        triggerVariant="option"
        onChange={(option) => {
          setChosen(option);
          onChange(option?.value);
        }}
      />
    </FormField>
  );
}

export function OptionSection({
  label,
  enabled,
  onChange,
  children,
  actionAfterContent = false,
}: {
  label: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  children: ReactNode;
  actionAfterContent?: boolean;
}) {
  const action = (
    <Button formAction="none" onClick={() => onChange(!enabled)}>
      {enabled ? 'Clear' : 'Set'} {label}
    </Button>
  );
  return (
    <SpaceBetween size="s">
      {!actionAfterContent && action}
      {enabled && children}
      {actionAfterContent && action}
    </SpaceBetween>
  );
}

export function ListRows<T>({
  label,
  item,
  rows,
  empty,
  limit,
  error,
  onChange,
  render,
}: Field & {
  item: string;
  rows: readonly Row<T>[];
  empty: () => T;
  limit?: number;
  onChange: (rows: Row<T>[]) => void;
  render: (row: Row<T>, index: number, change: (value: T) => void) => ReactNode;
}) {
  return (
    <FormField
      label={label}
      errorText={error}
      constraintText={limit === undefined ? undefined : `Up to ${limit} ${label.toLowerCase()}.`}
    >
      <SpaceBetween size="s">
        {rows.map((row, index) => (
          <SpaceBetween key={row.key} size="xs">
            {render(row, index, (value) =>
              onChange(rows.map((each) => (each.key === row.key ? { ...each, value } : each))),
            )}
            <Button
              formAction="none"
              ariaLabel={`Remove ${item} ${index + 1}`}
              onClick={() => onChange(rows.filter(({ key }) => key !== row.key))}
            >
              Remove
            </Button>
          </SpaceBetween>
        ))}
        <Button
          formAction="none"
          disabled={limit !== undefined && rows.length >= limit}
          onClick={() => onChange([...rows, newRow(empty())])}
        >
          Add {item}
        </Button>
      </SpaceBetween>
    </FormField>
  );
}
