import Alert from '@cloudscape-design/components/alert';
import FormField from '@cloudscape-design/components/form-field';
import { useState } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { useHeldChoice } from '../../../components/held-choice';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf } from '../../../components/use-token-listing';
import { DESCRIBE_REGIONS, listRoutingRegions, type RoutingRegion } from '../../../lib/ec2-regions';

interface ReplicationRegionProps {
  connection: AreaConnection;
  start: string | undefined;
  region: string;
  disabled: boolean;
  onChange: (region: string) => void;
}

export function ReplicationRegion({ connection, start, region, disabled, onChange }: ReplicationRegionProps) {
  const [failure, setFailure] = useState<ReturnType<typeof failureOf>>();
  const unavailable = failure?.kind === 'not-implemented';
  const source: ChoiceSource<RoutingRegion> = {
    key: ['ecr', 'replication-regions'],
    endpoint: connection.engineOrigin,
    operation: DESCRIBE_REGIONS,
    filtering: 'local',
    readAgainOnOpen: true,
    async read(endpoint, _text, _token, signal) {
      if (!signal.aborted) setFailure(undefined);
      try {
        return { items: await listRoutingRegions(endpoint, signal) };
      } catch (error) {
        if (!signal.aborted) setFailure(failureOf(error, DESCRIBE_REGIONS));
        throw error;
      }
    },
    optionOf: ({ name, optInStatus }) => ({
      value: name,
      label: name,
      ...(optInStatus === undefined ? {} : { description: optInStatus }),
    }),
  };
  const value = region === '' ? undefined : { name: region };
  const choices = useHeldChoice(
    source,
    start === undefined || start === '' ? undefined : { name: start },
    value,
    (first, second) => first.name === second.name,
  );

  return (
    <FormField
      label="Region"
      errorText={region === '' ? 'Choose a Region.' : undefined}
      constraintText={
        failure?.kind === 'engine-did-not-answer'
          ? 'Check the engine connection, then retry.'
          : failure?.kind === 'emulator-did-not-answer'
            ? 'Check the emulator in Connection status.'
            : undefined
      }
    >
      <fieldset disabled={disabled || unavailable} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
        <ChoiceSelect
          key={String(unavailable)}
          source={choices}
          connection={connection}
          things="Regions"
          none="No Regions available"
          placeholder="Choose a Region"
          value={value}
          invalid={region === ''}
          triggerVariant="option"
          onChange={(choice) => onChange(choice?.name ?? '')}
        />
      </fieldset>
      {unavailable && (
        <Alert type="info" header="Not implemented by the emulator">
          {readFailureState(failure, connection, 'Regions').detail}
        </Alert>
      )}
    </FormField>
  );
}
