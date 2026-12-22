import FormField from '@cloudscape-design/components/form-field';

import { ChoiceSelect, optional } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { EngineChoice, ParameterGroupChoice, VersionChoice } from '../choice-api';
import { engineChoices, parameterGroupChoices, versionChoices } from '../choice-sources';

type FieldProps<T> = {
  connection: AreaConnection;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  error?: string | undefined;
};

export function EngineField({ connection, value, onChange, error }: FieldProps<EngineChoice>) {
  return (
    <FormField label="Engine" {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={engineChoices(connection.engineOrigin)}
        things="engines"
        none="No engines available"
        placeholder="Choose engine"
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

export function VersionField({
  connection,
  value,
  onChange,
  error,
  engine,
  checking,
}: FieldProps<VersionChoice> & { engine: string | undefined; checking?: boolean }) {
  return (
    <FormField label="Engine version" {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={versionChoices(connection.engineOrigin, engine)}
        things="engine versions"
        none="No engine versions available"
        placeholder="Choose engine version"
        lockedBy={engine === undefined ? 'engine' : undefined}
        held={checking ? 'Checking engine version' : undefined}
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

export function ParameterGroupField({
  connection,
  value,
  onChange,
  error,
  family,
  creating,
  lockedBy,
}: FieldProps<ParameterGroupChoice> & {
  family: string | undefined;
  creating: boolean;
  lockedBy?: string | undefined;
}) {
  return (
    <FormField label={creating ? 'Parameter group - optional' : 'Parameter group'} {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={parameterGroupChoices(connection.engineOrigin, family, creating)}
        things="parameter groups"
        none="No parameter groups available"
        placeholder="Choose parameter group"
        fixed={creating ? 'Use default' : undefined}
        fixedDescription="Leave this setting out of the request."
        lockedBy={lockedBy ?? (family === undefined ? 'engine version' : undefined)}
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}
