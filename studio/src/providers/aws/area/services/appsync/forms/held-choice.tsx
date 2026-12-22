import FormField from '@cloudscape-design/components/form-field';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { NOT_IN_LIST, optional, useChoiceField } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { identityOption } from '../../../components/name-identity';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';

export const NONE_DESCRIPTION = 'Leave this setting out of the request.';

const NONE_OPTION = { value: '', label: 'None', description: NONE_DESCRIPTION };

interface HeldChoiceProps<T> {
  label: string;
  things: string;
  connection: AreaConnection;
  source: ChoiceSource<T>;
  value: string | undefined;
  starting?: string | undefined;
  optionalValue?: boolean | undefined;
  onChange: (value: string | undefined) => void;
  disabled: boolean;
  error?: string | undefined;
  description?: string | undefined;
  selectRef: (control: SelectProps.Ref | null) => void;
}

type Membership = { kind: 'unresolved' } | { kind: 'absent' } | { kind: 'listed'; option: ChoiceOption };

function choiceFailure(failure: RequestFailure): string {
  const { operation } = failure;
  switch (failure.kind) {
    case 'access-denied':
      return `Access denied. ${operation} was refused: ${failure.message}`;
    case 'not-implemented':
      return `Not implemented by the emulator. ${operation} is unavailable.`;
    case 'engine-did-not-answer':
      return `${operation} failed. The EmuForge engine is not answering. Check the engine connection.`;
    case 'emulator-did-not-answer':
      return `${operation} failed. The emulator is not answering. Check the emulator connection.`;
    case 'other':
      return `${operation} failed. ${[failure.code, failure.message].filter(Boolean).join(': ')}`;
  }
}

export function HeldChoice<T>({
  label,
  things,
  connection,
  source,
  value,
  starting,
  optionalValue,
  onChange,
  disabled,
  error,
  description,
  selectRef,
}: HeldChoiceProps<T>) {
  const [membership, setMembership] = useState<Membership>({ kind: 'unresolved' });
  const [picked, setPicked] = useState<ChoiceOption>();
  const tracked: ChoiceSource<T> = {
    ...source,
    async read(at, text, token, signal) {
      let page = await source.read(at, text, token, signal);
      // An empty page with a continuation cannot establish the absence of a starting choice.
      while (!signal.aborted && page.items.length === 0 && page.next !== undefined) {
        page = await source.read(at, text, page.next, signal);
      }
      if (starting !== undefined && !signal.aborted) {
        const option = page.items.map(source.optionOf).find((item) => item.value === starting);
        setMembership((current) => {
          if (option !== undefined) return { kind: 'listed', option };
          if (token !== undefined && current.kind === 'listed') return current;
          return { kind: page.next === undefined ? 'absent' : 'unresolved' };
        });
      }
      return page;
    },
  };
  const fixed = optionalValue ? NONE_OPTION : undefined;
  const { choices, fieldRef, options, shown, props } = useChoiceField(
    {
      source: tracked,
      connection,
      things,
      none: `No ${things} available`,
      onOpen: () => setMembership({ kind: 'unresolved' }),
    },
    fixed,
  );

  const failure = choices.failure;
  const unavailable = failure?.kind === 'not-implemented';
  let selected: SelectProps.Option | undefined;
  if (value === undefined) {
    selected = fixed;
  } else if (value === starting) {
    selected =
      membership.kind === 'listed'
        ? identityOption(membership.option)
        : {
            value,
            label: value,
            description:
              membership.kind === 'absent' && failure === undefined ? NOT_IN_LIST : 'Availability not yet confirmed.',
          };
  } else {
    selected = picked?.value === value ? identityOption(picked) : { value, label: value };
  }

  return (
    <FormField label={label} {...optional({ description, errorText: error })}>
      <div ref={fieldRef}>
        <Select
          {...props}
          ref={selectRef}
          ariaLabel={label}
          placeholder={`Choose ${label.toLowerCase()}`}
          invalid={error !== undefined}
          disabled={disabled}
          selectedOption={selected ?? null}
          options={shown}
          triggerVariant="option"
          dropdownRole="dialog"
          {...(failure === undefined
            ? {}
            : {
                errorText: choiceFailure(failure),
                recoveryText: unavailable ? '' : 'Retry',
              })}
          onChange={({ detail }) => {
            const option = options.find((item) => item.value === detail.selectedOption.value && !item.disabled);
            if (option?.value === undefined || disabled) return;
            if (option.value === '') {
              onChange(undefined);
            } else {
              const original = choices.choices?.map(source.optionOf).find(({ value: id }) => id === option.value);
              if (original === undefined) return;
              setPicked(original);
              onChange(original.value);
            }
          }}
        />
      </div>
    </FormField>
  );
}
