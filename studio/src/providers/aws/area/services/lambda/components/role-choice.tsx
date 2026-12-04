import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import type { Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { roleChoices, type RoleChoice } from '../../../components/role-choices';

interface LambdaRoleChoiceProps {
  connection: AreaConnection;
  label: string;
  value: RoleChoice | undefined;
  onChange: (role: RoleChoice | undefined) => void;
  errorText?: string | undefined;
  selectRef?: Ref<SelectProps.Ref> | undefined;
}

export function LambdaRoleChoice({ connection, label, value, onChange, errorText, selectRef }: LambdaRoleChoiceProps) {
  const source = roleChoices(
    connection.engineOrigin,
    (role) => ({ description: role.description === undefined ? role.arn : `${role.arn} · ${role.description}` }),
    'lambda.amazonaws.com',
  );

  return (
    <FormField
      label={label}
      description="Only roles whose trust policy names lambda.amazonaws.com: the emulator refuses any other."
      errorText={errorText}
    >
      <ChoiceSelect
        source={source}
        connection={connection}
        things="roles"
        placeholder="Choose an existing role"
        none="No roles in the emulator trust Lambda"
        value={value}
        onChange={onChange}
        invalid={errorText !== undefined}
        selectRef={selectRef}
      />
    </FormField>
  );
}
