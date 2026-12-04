import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import { useImperativeHandle, useRef, type Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { roleChoices, type RoleChoice } from '../../../components/role-choices';
import { useHeldChoices } from '../queries';
import { HeldChoiceFailure } from './held-choice-failure';

interface LambdaRoleChoiceProps {
  connection: AreaConnection;
  label: string;
  value: RoleChoice | undefined;
  onChange: (role: RoleChoice | undefined) => void;
  errorText?: string | undefined;
  selectRef?: Ref<SelectProps.Ref> | undefined;
  heldArn?: string | undefined;
}

export function LambdaRoleChoice({
  connection,
  label,
  value,
  onChange,
  errorText,
  selectRef,
  heldArn,
}: LambdaRoleChoiceProps) {
  const source = roleChoices(
    connection.engineOrigin,
    (role) => ({ description: role.description === undefined ? role.arn : `${role.arn} · ${role.description}` }),
    'lambda.amazonaws.com',
  );

  const pickerRef = useRef<SelectProps.Ref>(null);
  useImperativeHandle(selectRef, () => ({ focus: () => pickerRef.current?.focus() }), []);
  const held = useHeldChoices(source, heldArn === undefined ? [] : [heldArn]);
  const isHeld = heldArn !== undefined && value?.arn === heldArn;
  const missing = isHeld && held.items !== undefined && !held.items.has(heldArn);
  const selected = isHeld ? (held.items?.get(heldArn) ?? value) : value;
  const described = {
    ...source,
    optionOf: (role: RoleChoice) =>
      missing && role === selected
        ? { ...source.optionOf(role), description: "Not in the emulator's list" }
        : source.optionOf(role),
  };

  return (
    <FormField
      label={label}
      description="Only roles whose trust policy names lambda.amazonaws.com: the emulator refuses any other."
      errorText={errorText}
    >
      <ChoiceSelect
        source={described}
        connection={connection}
        things="roles"
        placeholder="Choose an existing role"
        none="No roles in the emulator trust Lambda"
        value={selected}
        triggerVariant={missing ? 'option' : undefined}
        onChange={onChange}
        invalid={errorText !== undefined}
        selectRef={pickerRef}
      />
      {isHeld && (
        <HeldChoiceFailure
          state={held.failure === undefined ? undefined : readFailureState(held.failure, connection, 'roles')}
          loading={held.loading}
          recovered={held.items !== undefined}
          onRetry={held.refresh}
          pickerRef={pickerRef}
        />
      )}
    </FormField>
  );
}
