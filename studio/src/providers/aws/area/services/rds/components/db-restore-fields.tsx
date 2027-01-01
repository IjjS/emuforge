import FormField from '@cloudscape-design/components/form-field';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { ChoiceSelect, optional } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { identityOption } from '../../../components/name-identity';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import type { Flag } from '../db-restore-form';
import { useFollowedChoices } from '../db-restore-queries';
import { FieldReadStatus } from './choice-fields';

// The optional fields of "Restore DB snapshot" (issue 579). Every one starts on "Chosen by the emulator", which sends
// nothing, and stays in its place while what it depends on is missing, being read or failed: it is then unavailable
// and says why, and the restore can still be sent without it.

const OMITTED = {
  value: '',
  label: 'Chosen by the emulator',
  description: 'Leave this setting out of the request.',
} as const;

/** Why a field cannot be used: its parent's read, or a `reason` in words. */
export interface FieldGate {
  /** What is read, as the read's status names it. */
  thing?: string;
  failure?: RequestFailure | undefined;
  retry?: () => void;
  reason?: string;
}

interface FieldProps {
  connection: AreaConnection;
  label: string;
  description?: string | undefined;
  /** Given while the field is unavailable. */
  gate?: FieldGate | undefined;
}

function OptionalField({
  connection,
  label,
  description,
  gate,
  gone,
  children,
}: FieldProps & { gone?: string | undefined; children: ReactNode }) {
  return (
    <FormField
      label={`${label} - optional`}
      {...optional({
        description,
        constraintText: gate?.reason,
        warningText: gone === undefined ? undefined : `${gone} is no longer in the emulator's list.`,
      })}
    >
      <SpaceBetween size="xs">
        {children}
        {gate?.thing !== undefined && (
          <FieldReadStatus
            connection={connection}
            thing={gate.thing}
            failure={gate.failure}
            loading={gate.failure === undefined}
            retry={() => gate.retry?.()}
          />
        )}
      </SpaceBetween>
    </FormField>
  );
}

interface ListedFieldProps<T> extends FieldProps {
  /** Read only while the field is available. */
  source: ChoiceSource<T>;
  /** The plural of what is chosen. */
  things: string;
  /** The words of an empty list. */
  none?: string | undefined;
}

/** One choice of a list the emulator holds, dropped when a fresh whole list no longer has it. */
export function RestoreChoiceField<T>({
  source,
  things,
  none = `No ${things} found.`,
  lockedBy,
  value,
  onChange,
  ...field
}: ListedFieldProps<T> & {
  lockedBy?: string | undefined;
  value: T | undefined;
  onChange: (choice: T | undefined) => void;
}) {
  const [gone, setGone] = useState<string>();
  const selected = value === undefined ? undefined : source.optionOf(value);
  const followed = useFollowedChoices(source, (items, whole) => {
    if (selected === undefined) return;
    const fresh = items.find((item) => source.optionOf(item).value === selected.value);
    if (fresh !== undefined) {
      onChange(fresh);
    } else if (whole) {
      setGone(selected.label);
      onChange(undefined);
    }
  });

  return (
    <OptionalField {...field} gone={value === undefined ? gone : undefined}>
      {field.gate === undefined ? (
        <ChoiceSelect
          source={followed}
          connection={field.connection}
          things={things}
          none={none}
          fixed={OMITTED.label}
          fixedDescription={OMITTED.description}
          lockedBy={lockedBy}
          triggerVariant="option"
          value={value}
          onChange={(choice) => {
            setGone(undefined);
            onChange(choice);
          }}
        />
      ) : (
        <Select
          disabled
          options={[]}
          selectedOption={selected === undefined ? OMITTED : identityOption(selected)}
          triggerVariant="option"
        />
      )}
    </OptionalField>
  );
}

/** Several choices of a list the emulator holds, each dropped when a fresh whole list no longer has it. */
export function RestoreChoicesField<T>({
  source,
  things,
  none = `No ${things} found.`,
  value,
  onChange,
  ...field
}: ListedFieldProps<T> & { value: readonly T[]; onChange: (choices: readonly T[]) => void }) {
  const [gone, setGone] = useState<string>();
  const idOf = (choice: T) => source.optionOf(choice).value;
  const followed = useFollowedChoices(source, (items, whole) => {
    const fresh = new Map(items.map((item) => [idOf(item), item]));
    const missing = whole ? value.filter((choice) => !fresh.has(idOf(choice))) : [];
    if (missing.length > 0) setGone(missing.map((choice) => source.optionOf(choice).label).join(', '));
    if (value.length > 0) {
      onChange(value.filter((choice) => !missing.includes(choice)).map((choice) => fresh.get(idOf(choice)) ?? choice));
    }
  });

  return (
    <OptionalField {...field} gone={gone}>
      {field.gate === undefined ? (
        <ChoiceMultiselect
          source={followed}
          connection={field.connection}
          things={things}
          none={none}
          fixed={OMITTED.label}
          fixedDescription={OMITTED.description}
          value={value}
          onChange={(choices) => {
            setGone(undefined);
            onChange(choices);
          }}
        />
      ) : (
        <Multiselect
          disabled
          options={[]}
          placeholder={OMITTED.label}
          selectedOptions={value.map((choice) => identityOption(source.optionOf(choice)))}
        />
      )}
    </OptionalField>
  );
}

function FixedSelect({
  options,
  value,
  disabled = false,
  onChange,
}: {
  options: readonly SelectProps.Option[];
  value: string | undefined;
  disabled?: boolean;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Select
      disabled={disabled}
      options={[OMITTED, ...options]}
      selectedOption={options.find((option) => option.value === value) ?? OMITTED}
      triggerVariant="option"
      onChange={({ detail }) => onChange(detail.selectedOption.value || undefined)}
    />
  );
}

/** One of the network types a read names. */
export function RestoreNetworkField({
  types,
  from,
  value,
  onChange,
  ...field
}: FieldProps & {
  types: readonly string[];
  /** What the types are read for: the snapshot's engine and version. */
  from: string;
  value: string | undefined;
  onChange: (type: string | undefined) => void;
}) {
  return (
    <OptionalField {...field}>
      <FixedSelect
        disabled={field.gate !== undefined}
        options={types.map((type) => ({ value: type, label: type, description: `Supported by ${from}.` }))}
        value={value}
        onChange={onChange}
      />
    </OptionalField>
  );
}

const ON = 'on';
const OFF = 'off';

/** An optional flag: left out, true or false. `gate` holds back "On" alone. */
export function RestoreFlagField({
  value,
  onChange,
  ...field
}: FieldProps & { value: Flag; onChange: (flag: Flag) => void }) {
  const { label, gate } = field;
  const onHeld =
    gate === undefined ? {} : { disabled: true, disabledReason: gate.reason ?? `${label} support has not been read.` };
  return (
    <OptionalField {...field}>
      <FixedSelect
        options={[
          { value: ON, label: 'On', description: `Send true for ${label}.`, ...onHeld },
          { value: OFF, label: 'Off', description: `Send false for ${label}.` },
        ]}
        value={value === undefined ? undefined : value ? ON : OFF}
        onChange={(chosen) => onChange(chosen === undefined ? undefined : chosen === ON)}
      />
    </OptionalField>
  );
}
