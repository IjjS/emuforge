import FormField from '@cloudscape-design/components/form-field';
import Select, { type SelectProps } from '@cloudscape-design/components/select';

import type { ChoiceOption } from '../../../components/use-paged-choices';
import { switchOptions } from '../choices/fixed';

/** Where a list that depends on the version stands. */
export interface OptionStatus {
  state: 'loading' | 'failed' | 'finished';
  /** The plural of what is listed. */
  things: string;
  /** Said at the end of a finished list. */
  end?: string | undefined;
  /** Absent when asking again cannot help. */
  onRetry?: (() => void) | undefined;
}

function statusProps({ state, things, end, onRetry }: OptionStatus): Partial<SelectProps> {
  switch (state) {
    case 'loading':
      return { statusType: 'loading', loadingText: `Loading ${things}` };
    case 'failed':
      return {
        statusType: 'error',
        errorText: `The ${things} could not be loaded.`,
        ...(onRetry && {
          recoveryText: 'Retry',
          onLoadItems: ({ detail }) => {
            if (detail.samePage) onRetry();
          },
        }),
      };
    case 'finished':
      return end === undefined ? {} : { statusType: 'finished', finishedText: end };
  }
}

interface SettingFieldProps {
  label: string;
  unset: ChoiceOption | undefined;
  constraint?: string | undefined;
  disabled: boolean;
}

interface SettingSelectProps<T extends string> extends SettingFieldProps {
  options: readonly ChoiceOption[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  /** Shown until a choice is made in place of one the version took away. */
  placeholder?: string | undefined;
  error?: string | undefined;
  status?: OptionStatus | undefined;
}

/** One choice of a fixed set, where the first can leave the setting out of the request. */
export function SettingSelect<T extends string>({
  label,
  options,
  value,
  unset,
  onChange,
  constraint,
  placeholder,
  error,
  status,
  disabled,
}: SettingSelectProps<T>) {
  const offered = unset === undefined ? options : [unset, ...options];
  const empty = placeholder === undefined ? unset : undefined;
  const chosen =
    value === undefined ? empty : (options.find((option) => option.value === value) ?? { value, label: value });
  return (
    <FormField label={label} constraintText={constraint} errorText={error}>
      <Select
        options={offered}
        selectedOption={chosen ?? null}
        triggerVariant="option"
        invalid={Boolean(error)}
        disabled={disabled}
        {...(placeholder !== undefined && { placeholder })}
        {...(status && statusProps(status))}
        onChange={({ detail }) => onChange((detail.selectedOption.value || undefined) as T | undefined)}
      />
    </FormField>
  );
}

interface SwitchSelectProps extends SettingFieldProps {
  /** The setting's name in the description of what each choice sends. */
  setting: string;
  value: boolean | undefined;
  onChange: (value: boolean | undefined) => void;
}

export function SwitchSelect({ setting, value, onChange, ...field }: SwitchSelectProps) {
  return (
    <SettingSelect
      {...field}
      options={switchOptions(setting)}
      value={value === undefined ? undefined : value ? 'true' : 'false'}
      onChange={(chosen) => onChange(chosen === undefined ? undefined : chosen === 'true')}
    />
  );
}
