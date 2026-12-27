import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { RequestError } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { identityOption } from '../../../components/name-identity';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { Ec2ReadSelect } from './ec2-read-choice';
import { unavailableRead, type UnavailableRead } from './ec2-read-unavailable';
import type { VolumeChoice } from './volume-choice-check';
import { volumeOutage } from './volume-outage';
import {
  PreviousChoiceCheck,
  previousChoiceMissing,
  VolumeFieldFailure,
  VolumeFieldReason,
} from './volume-read-failure';

interface VolumeOptionalFieldProps<T> {
  label: string;
  /** What is chosen, and its plural, as the states name them. */
  thing: string;
  things: string;
  ariaLabel: string;
  fixed: string;
  fixedDescription: string;
  source: ChoiceSource<T>;
  connection: AreaConnection;
  choice: VolumeChoice<T>;
  held: string | undefined;
}

interface ReadChoiceProps<T> extends Omit<VolumeOptionalFieldProps<T>, 'label' | 'thing'> {
  onRefused: (failure: UnavailableRead) => void;
}

/** The field while its choices can be read: unavailable once a read is answered 501, with the choices already read. */
function ReadChoice<T>({ source, choice, onRefused, ...props }: ReadChoiceProps<T>) {
  type Page = Awaited<ReturnType<ChoiceSource<T>['read']>>;
  const watch = async (ask: () => Promise<Page>, signal: AbortSignal): Promise<Page> => {
    try {
      const page = await ask();
      const { readNext } = page;
      if (readNext === undefined) return page;
      return { ...page, readNext: (nextSignal) => watch(() => readNext(nextSignal), nextSignal) };
    } catch (error) {
      const refused = error instanceof RequestError ? unavailableRead(error.failure) : undefined;
      if (refused !== undefined && !signal.aborted) onRefused(refused);
      throw error;
    }
  };
  return (
    <Ec2ReadSelect
      {...props}
      value={choice.value}
      onChange={choice.choose}
      source={{
        ...source,
        // One page of KMS keys takes three operations. The field is held unavailable under the one refused.
        operation: choice.refused?.operation ?? source.operation,
        read: (endpoint, text, token, signal) => watch(() => source.read(endpoint, text, token, signal), signal),
      }}
    />
  );
}

/**
 * An optional choice of the volume form. It cannot open during a known outage, and once the check of a previous
 * choice is answered 501 it offers its fixed first choice alone. A 501 to its own list ends the check as well. A
 * choice not checked yet stays shown by its name.
 */
export function VolumeOptionalField<T>(props: VolumeOptionalFieldProps<T>) {
  const { label, thing, ...field } = props;
  const { things, ariaLabel, fixed, fixedDescription, source, connection, choice, held } = field;
  // The list that was refused stays as it is, with the choices it had read. A later mount of the field has none.
  const [listRefusal, setListRefusal] = useState<UnavailableRead>();
  const outage = volumeOutage(connection, things);
  const refused = choice.refused === listRefusal ? undefined : choice.refused;
  const reason = outage ?? (refused && readFailureState(refused, connection, things));
  const fixedOption = { value: '', label: fixed, description: fixedDescription };

  return (
    <SpaceBetween size="xs">
      <FormField
        label={label}
        constraintText={reason && <VolumeFieldReason state={reason} />}
        warningText={outage === undefined && choice.missing ? previousChoiceMissing(thing) : undefined}
      >
        {reason === undefined ? (
          <ReadChoice
            {...field}
            onRefused={(failure) => {
              setListRefusal(failure);
              choice.refuse(failure);
            }}
          />
        ) : (
          <Select
            disabled={outage !== undefined || held !== undefined}
            selectedOption={
              choice.value === undefined
                ? fixedOption
                : { value: 'previous', label: identityOption(source.optionOf(choice.value)).label }
            }
            options={outage === undefined ? [fixedOption] : []}
            triggerVariant="option"
            ariaLabel={ariaLabel}
            onChange={() => {
              choice.choose(undefined);
            }}
          />
        )}
      </FormField>
      <PreviousChoiceCheck
        thing={thing}
        checking={outage === undefined && !choice.ready && choice.failure === undefined && choice.refused === undefined}
      />
      {outage === undefined && choice.failure !== undefined && choice.refused === undefined && (
        <VolumeFieldFailure
          state={readFailureState(choice.failure, connection, things)}
          thing={things}
          onRetry={choice.retry}
        />
      )}
    </SpaceBetween>
  );
}
