import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { FixedChoiceDescription, NOT_IN_LIST, optional, useChoiceField } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { actionFailureItem } from '../../../../components/failure-states';
import { identityOption } from '../../../../components/name-identity';
import type { ChoiceOption, ChoiceSource } from '../../../../components/use-paged-choices';
import { failureOf } from '../../../../components/use-token-listing';
import { missingChoiceResource } from '../../record-choices';
import { equalChoice, useMembership } from './choice-membership';

interface RecordChoiceProps<T> {
  source: ChoiceSource<T>;
  connection: AreaConnection;
  label: string;
  things: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  original?: string | undefined;
  sameValue?: (left: string, right: string) => boolean;
  fixed?: ChoiceOption | undefined;
  description?: string | undefined;
  error?: string | undefined;
  empty?: string | undefined;
  scopeLabel?: string | undefined;
  reconciliation?:
    | {
        checking: boolean;
        cleared: boolean;
        failure: RequestFailure | undefined;
        retry: () => void;
      }
    | undefined;
}

function missingResource(failure: RequestFailure | undefined) {
  if (failure === undefined) return undefined;
  if (failure.kind === 'other' && failure.code === 'HostedZoneNotListed' && failure.operation === 'ListHostedZones') {
    return 'hosted-zone';
  }
  return missingChoiceResource(failure);
}

function missingMessage(failure: RequestFailure | undefined, scopeLabel: string | undefined) {
  switch (missingResource(failure)) {
    case 'hosted-zone':
      return `Hosted zone not found: ${scopeLabel ?? ''}.`;
    case 'cidr-collection':
      return 'This CIDR collection is no longer in the emulator.';
    default:
      return undefined;
  }
}

function failureMessage(failure: RequestFailure, things: string) {
  const prefix = `Could not load ${things}.`;
  switch (failure.kind) {
    case 'access-denied':
      return `${prefix} Access denied. ${failure.operation} was refused: ${failure.message}`;
    case 'not-implemented':
      return `Not implemented by the emulator. ${failure.operation} answered 501 Not Implemented.`;
    case 'other':
      return `${prefix} ${failure.operation}: ${failure.code}${failure.message ? ` — ${failure.message}` : ''}.`;
    case 'engine-did-not-answer':
    case 'emulator-did-not-answer':
      return `${prefix} ${failure.operation} did not complete.`;
  }
}

export function LockedChoiceField({
  label,
  parent,
  description,
}: {
  label: string;
  parent: string;
  description?: string;
}) {
  return (
    <FormField label={label} {...optional({ description })}>
      <Select ariaLabel={label} options={[]} selectedOption={null} placeholder={`Choose ${parent} first.`} disabled />
    </FormField>
  );
}

export function RecordChoiceField<T>({
  source,
  connection,
  label,
  things,
  placeholder = `Choose ${label.toLowerCase()}`,
  value,
  original,
  onChange,
  sameValue = equalChoice,
  fixed,
  description,
  error,
  empty,
  scopeLabel,
  reconciliation,
}: RecordChoiceProps<T>) {
  const [generation, setGeneration] = useState(0);
  const [picked, setPicked] = useState<ChoiceOption>();
  const isOriginal = value !== '' && original !== undefined && sameValue(value, original);
  const heldOriginal = isOriginal && fixed?.value !== value ? value : undefined;
  const membership = useMembership(source, heldOriginal, generation, sameValue);
  const lookupFailure =
    membership.isError && !membership.isFetching ? failureOf(membership.error, source.operation) : undefined;
  const {
    choices,
    fieldRef,
    items,
    options,
    shown,
    props: fieldProps,
  } = useChoiceField(
    {
      source,
      connection,
      things,
      none: empty ?? `No ${things} found.`,
      onOpen: () => setGeneration((current) => current + 1),
    },
    fixed,
  );
  const failure = choices.failure;
  const reconciliationFailure = reconciliation?.failure;
  const missing = missingMessage(failure ?? lookupFailure ?? reconciliationFailure, scopeLabel);
  const blocked = failure?.kind === 'not-implemented';
  const connectivity = failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer';
  const listed = items.find((item) => sameValue(source.optionOf(item).value, value));
  const found = listed === undefined && membership.data?.kind === 'present' ? membership.data.item : listed;
  const unlisted = isOriginal && (membership.data?.kind === 'absent' || missing !== undefined);
  const selected =
    fixed?.value === value
      ? fixed
      : found !== undefined && !unlisted
        ? source.optionOf(found)
        : value === ''
          ? undefined
          : {
              ...(picked?.value === value ? picked : { value, label: value }),
              ...(unlisted && { description: NOT_IN_LIST }),
            };
  const selectedOption = selected === undefined ? null : identityOption(selected);
  const fixedDescription = fixed?.value === value ? fixed.description : undefined;
  const notice =
    reconciliation?.cleared && scopeLabel !== undefined
      ? `Choose ${label.toLowerCase()} for ${scopeLabel}.`
      : undefined;

  return (
    <FormField label={label} {...optional({ description, errorText: error, constraintText: notice })}>
      <div ref={fieldRef}>
        <Select
          {...fieldProps}
          ariaLabel={fixedDescription === undefined ? label : `${label} ${fixed?.label ?? ''} ${fixedDescription}`}
          placeholder={placeholder}
          selectedOption={selectedOption}
          options={shown}
          triggerVariant="option"
          dropdownRole="dialog"
          {...optional({ invalid: error === undefined ? undefined : true })}
          {...(failure === undefined
            ? {}
            : {
                errorText: failureMessage(failure, things),
                recoveryText: blocked ? '' : 'Retry',
              })}
          renderOption={({ item }) =>
            item.type === 'trigger' && fixedDescription !== undefined ? (
              <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
                {item.option.label}
                <FixedChoiceDescription>{fixedDescription}</FixedChoiceDescription>
              </Box>
            ) : null
          }
          onChange={({ detail }) => {
            const option = options.find(
              ({ value: listedValue, disabled }) => detail.selectedOption.value === listedValue && disabled !== true,
            );
            if (option?.value === undefined) return;
            setPicked({
              value: option.value,
              label: option.label ?? option.value,
              ...optional({ description: option.description }),
            });
            onChange(option.value);
          }}
        />
        {reconciliation?.checking && <Box nativeAttributes={{ role: 'status' }}>Checking {things}…</Box>}
        {missing !== undefined && <Box nativeAttributes={{ role: 'status' }}>{missing}</Box>}
        {connectivity && <ChoiceFailure failure={failure} connection={connection} />}
        {reconciliation !== undefined && reconciliationFailure !== undefined && (
          <SpaceBetween size="xxs">
            <ChoiceFailure failure={reconciliationFailure} connection={connection} things={things} />
            {reconciliationFailure.kind !== 'not-implemented' && (
              <Button variant="inline-link" formAction="none" onClick={reconciliation.retry}>
                Retry
              </Button>
            )}
          </SpaceBetween>
        )}
      </div>
    </FormField>
  );
}

function ChoiceFailure({
  failure,
  connection,
  things,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  things?: string;
}) {
  const item = actionFailureItem(failure, failure.operation, connection.engineOrigin);
  return (
    <Box nativeAttributes={{ role: 'status' }}>
      {things !== undefined && failure.kind !== 'not-implemented' && `Could not load ${things}. `}
      {item.header}. {item.content}
    </Box>
  );
}

export function FixedRecordChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  constraint,
  error,
}: {
  label: string;
  options: readonly (SelectProps.Option & { value: T })[];
  value: T | '';
  onChange: (value: T) => void;
  constraint?: string | undefined;
  error?: string | undefined;
}) {
  return (
    <FormField label={label} {...optional({ constraintText: constraint, errorText: error })}>
      <Select
        ariaLabel={label}
        options={options}
        selectedOption={options.find((option) => option.value === value) ?? null}
        placeholder={`Choose ${label.toLowerCase()}`}
        triggerVariant="option"
        onChange={({ detail }) => {
          const option = options.find((each) => each.value === detail.selectedOption.value);
          if (option !== undefined) onChange(option.value);
        }}
      />
    </FormField>
  );
}
