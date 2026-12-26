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
import { unavailableRead } from './ec2-read-unavailable';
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

/** The field while its choices can be read: unavailable once a read is answered 501. */
function ReadChoice<T>({ source, choice, ...props }: Omit<VolumeOptionalFieldProps<T>, 'label' | 'thing'>) {
  // One page of KMS keys takes three operations, each of them asked before the first page is returned. The field is
  // held unavailable under the operation the emulator refused.
  const [operation, setOperation] = useState(source.operation);
  return (
    <Ec2ReadSelect
      {...props}
      value={choice.value}
      onChange={choice.choose}
      source={{
        ...source,
        operation,
        read: async (endpoint, text, token, signal) => {
          try {
            return await source.read(endpoint, text, token, signal);
          } catch (error) {
            const refused = error instanceof RequestError ? unavailableRead(error.failure) : undefined;
            if (refused !== undefined && !signal.aborted) setOperation(refused.operation);
            throw error;
          }
        },
      }}
    />
  );
}

/**
 * An optional choice of the volume form. It cannot open during a known outage, and once the check of a previous
 * choice is answered 501 it offers its fixed first choice alone. A choice not checked yet stays shown by its name.
 */
export function VolumeOptionalField<T>(props: VolumeOptionalFieldProps<T>) {
  const { label, thing, ...field } = props;
  const { things, ariaLabel, fixed, fixedDescription, source, connection, choice, held } = field;
  const outage = volumeOutage(connection, things);
  const reason = outage ?? (choice.refused && readFailureState(choice.refused, connection, things));
  const fixedOption = { value: '', label: fixed, description: fixedDescription };

  return (
    <SpaceBetween size="xs">
      <FormField
        label={label}
        constraintText={reason && <VolumeFieldReason state={reason} />}
        warningText={outage === undefined && choice.missing ? previousChoiceMissing(thing) : undefined}
      >
        {reason === undefined ? (
          <ReadChoice {...field} />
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
