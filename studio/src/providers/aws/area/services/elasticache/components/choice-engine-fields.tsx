import FormField from '@cloudscape-design/components/form-field';

import { ChoiceSelect, optional } from '../../../components/choice-select';
import { useHeldChoice } from '../../../components/held-choice';
import type { AreaConnection } from '../../../components/emulator-line';
import type { EngineChoice, ParameterGroupChoice, VersionChoice } from '../choice-api';
import { engineChoices, parameterGroupChoices, versionChoices } from '../choice-sources';

type FieldProps<T> = {
  connection: AreaConnection;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  error?: string | undefined;
  start?: T | undefined;
  disabled?: boolean | undefined;
};

export function EngineField({ connection, value, onChange, error, start, disabled }: FieldProps<EngineChoice>) {
  const source = useHeldChoice(engineChoices(connection.engineOrigin), start, value, (a, b) => a.Engine === b.Engine);
  return (
    <FormField label="Engine" {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={source}
        held={disabled ? 'Engine changes require one cache node.' : undefined}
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
  start,
}: FieldProps<VersionChoice> & { engine: string | undefined; checking?: boolean }) {
  const source = useHeldChoice(
    versionChoices(connection.engineOrigin, engine),
    start,
    value,
    (a, b) => a.EngineVersion === b.EngineVersion,
  );
  return (
    <FormField label="Engine version" {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={source}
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
  start,
  checking,
}: FieldProps<ParameterGroupChoice> & {
  family: string | undefined;
  creating: boolean;
  lockedBy?: string | undefined;
  checking?: boolean | undefined;
}) {
  const source = useHeldChoice(
    parameterGroupChoices(connection.engineOrigin, family, creating),
    start,
    value,
    (a, b) => a.CacheParameterGroupName === b.CacheParameterGroupName,
  );
  return (
    <FormField label={creating ? 'Parameter group - optional' : 'Parameter group'} {...optional({ errorText: error })}>
      <ChoiceSelect
        connection={connection}
        source={source}
        held={checking ? 'Checking parameter group' : undefined}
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
