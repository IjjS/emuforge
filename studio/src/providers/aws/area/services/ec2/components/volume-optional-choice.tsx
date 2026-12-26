import Select from '@cloudscape-design/components/select';
import { useState } from 'react';

import { RequestError } from '../../../../../../lib/aws/request';
import type { ChoiceSelectProps } from '../../../components/choice-select';
import { Ec2ReadSelect } from './ec2-read-choice';
import { unavailableRead } from './ec2-read-unavailable';

interface VolumeOptionalChoiceProps<T> extends ChoiceSelectProps<T> {
  fixed: string;
  fixedDescription: string;
  /** The connection is known to be lost: the field cannot open, and its form field says why. */
  down: boolean;
}

/** An optional choice of the volume form: closed during a known outage, unavailable once its read is answered 501. */
export function VolumeOptionalChoice<T>({ down, ...props }: VolumeOptionalChoiceProps<T>) {
  const { source, fixed, fixedDescription, ariaLabel } = props;
  // One page of KMS keys takes three operations, each of them asked before the first page is returned. The field is
  // held unavailable under the operation the emulator refused.
  const [operation, setOperation] = useState(source.operation);

  if (down) {
    return (
      <Select
        disabled
        selectedOption={{ label: fixed, description: fixedDescription }}
        options={[]}
        triggerVariant="option"
        {...(ariaLabel !== undefined && { ariaLabel })}
      />
    );
  }

  return (
    <Ec2ReadSelect
      {...props}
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
