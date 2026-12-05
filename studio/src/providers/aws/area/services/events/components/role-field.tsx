import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import type { Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { useHeldChoice } from '../../../components/held-choice';
import { roleChoices, type RoleChoice } from '../../../components/role-choices';

interface RoleFieldProps {
  connection: AreaConnection;
  start: RoleChoice | undefined;
  value: RoleChoice | undefined;
  onChange: (role: RoleChoice | undefined) => void;
  noneDescription: string;
  disabled?: boolean | undefined;
  selectRef?: Ref<SelectProps.Ref> | undefined;
}

export function RoleField({
  connection,
  start,
  value,
  onChange,
  noneDescription,
  disabled,
  selectRef,
}: RoleFieldProps) {
  const roles = roleChoices(connection.engineOrigin, (role) => ({ description: role.arn }));
  const source = useHeldChoice(roles, start, value, (a, b) => a.arn === b.arn);

  return (
    <FormField label="Role">
      <div inert={disabled}>
        <ChoiceSelect
          source={source}
          connection={connection}
          things="roles"
          ariaLabel="Role"
          triggerVariant="option"
          fixed="None"
          fixedDescription={noneDescription}
          value={value}
          selectRef={selectRef}
          onChange={(role) => {
            if (disabled !== true) onChange(role);
          }}
        />
      </div>
    </FormField>
  );
}
