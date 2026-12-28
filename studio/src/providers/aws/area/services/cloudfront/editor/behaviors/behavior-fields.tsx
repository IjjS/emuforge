import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';

import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { readFailureState } from '../../../../components/failure-states';
import { useHeldChoice } from '../../../../components/held-choice';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { HeldChoiceSource } from '../../choices/sources';
import { FixedField } from '../origins/fields';
import { newRow, type Row } from './behavior-draft';
import { settings } from './fixed-options';
import type { StoredChoice } from './stored-choice';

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

function StoredChoiceFailure({
  failure,
  connection,
  things,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  things: string;
  onRetry: () => void;
}) {
  const { type, first, detail } = readFailureState(failure, connection, things);
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={type}>{first}</StatusIndicator>
      {detail !== undefined && <Box>{detail}</Box>}
      {failure.kind !== 'not-implemented' && (
        <Button formAction="none" onClick={onRetry}>
          Retry
        </Button>
      )}
    </SpaceBetween>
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
  stored,
  onChange,
}: Field & {
  connection: AreaConnection;
  source: HeldChoiceSource;
  value: string | undefined;
  optional?: boolean;
  lockedBy?: string | undefined;
  /** What the form found of the stored value before the picker opened. */
  stored?: StoredChoice;
  onChange: (value: string | undefined) => void;
}) {
  const [chosen, setChosen] = useState<ChoiceOption>();
  const picker = useRef<SelectProps.Ref>(null);
  const selected =
    value === undefined
      ? undefined
      : ([chosen, stored?.choice].find((option) => option?.value === value) ?? { value, label: value });
  const tracked = useHeldChoice(source, selected, selected, (a, b) => a.value === b.value);
  // The picker can have found the value since the form's own lookup failed.
  const described = selected !== undefined && tracked.optionOf(selected).description !== undefined;
  return (
    <FormField
      label={label}
      errorText={error}
      constraintText={lockedBy === undefined ? undefined : `Choose ${lockedBy} first.`}
    >
      <ChoiceSelect
        selectRef={picker}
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
      {stored?.failure !== undefined && !described && (
        <StoredChoiceFailure
          failure={stored.failure}
          connection={connection}
          things={source.things}
          onRetry={() => {
            // "Retry" leaves while the choices are read.
            picker.current?.focus();
            stored.retry();
          }}
        />
      )}
    </FormField>
  );
}

export function OptionSection({
  label,
  enabled,
  onChange,
  children,
}: {
  label: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  children: ReactNode;
}) {
  return (
    <SpaceBetween size="s">
      {enabled && children}
      <Button formAction="none" onClick={() => onChange(!enabled)}>
        {enabled ? 'Clear' : 'Set'} {label}
      </Button>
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
