import FormField from '@cloudscape-design/components/form-field';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { useHeldChoice } from '../../../components/held-choice';
import { configurationSetChoices } from '../configuration-sets';

interface ConfigurationSetFieldProps {
  connection: AreaConnection;
  mode: 'create' | 'edit';
  value: string | undefined;
  start?: string | undefined;
  held?: string | undefined;
  onChange: (value: string | undefined) => void;
}

export function ConfigurationSetField({ connection, mode, value, start, held, onChange }: ConfigurationSetFieldProps) {
  const source = useHeldChoice(configurationSetChoices(connection.engineOrigin), start, value, (a, b) => a === b);
  return (
    <FormField label="Default configuration set">
      <ChoiceSelect
        source={source}
        connection={connection}
        things="configuration sets"
        value={value}
        fixed="None"
        fixedDescription={
          mode === 'create'
            ? 'Leave the identity without a default configuration set.'
            : 'Remove the default configuration set.'
        }
        triggerVariant="option"
        held={held}
        onChange={onChange}
      />
    </FormField>
  );
}
