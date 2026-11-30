import type { GrantOperation } from '@aws-sdk/client-kms';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useImperativeHandle, type Ref, useRef } from 'react';

import { ChoiceMultiselect } from '../../../../components/choice-multiselect';
import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { grantOperationDescription, grantOperationsNarrowing, grantOperationsOf } from '../../key-kinds';
import {
  NAME_CONSTRAINT,
  NO_RETIRING_PRINCIPAL,
  type GrantDraft,
  type GrantErrors,
  type GrantKey,
} from './grant-draft';
import { principalChoices, type PrincipalChoice } from '../../principal-choices';

export interface GrantFieldsRef {
  focusGrantee: () => void;
  focusOperations: () => void;
  focusName: () => void;
}

/** The operations of a grant on this key, as a source of one page: no read, the set is the emulator's rule. */
function operationChoices(endpoint: string | undefined, key: GrantKey): ChoiceSource<GrantOperation> {
  return {
    key: ['kms', 'grant-operations', key.spec ?? null, key.usage ?? null],
    endpoint,
    operation: 'the grant operations of the key',
    filtering: 'local',
    read: () => Promise.resolve({ items: grantOperationsOf(key.spec, key.usage) }),
    optionOf: (operation) => ({
      value: operation,
      label: operation,
      description: grantOperationDescription(operation),
    }),
  };
}

export const SAVING_GRANT = 'The grant is being saved.';

export function GrantFields({
  draft,
  disabled,
  connection,
  grantKey,
  errors,
  ref,
  onChange,
}: {
  draft: GrantDraft;
  disabled: boolean;
  connection: AreaConnection;
  grantKey: GrantKey;
  /** The checks' messages, shown once a submit was tried. */
  errors: GrantErrors | undefined;
  ref?: Ref<GrantFieldsRef> | undefined;
  onChange: (draft: GrantDraft) => void;
}) {
  const grantee = useRef<SelectProps.Ref>(null);
  const operations = useRef<MultiselectProps.Ref>(null);
  const name = useRef<InputProps.Ref>(null);
  useImperativeHandle(
    ref,
    () => ({
      focusGrantee: () => grantee.current?.focus(),
      focusOperations: () => operations.current?.focus(),
      focusName: () => name.current?.focus(),
    }),
    [],
  );
  const endpoint = connection.engineOrigin;
  const principals = principalChoices(endpoint, grantKey.account);
  const held = disabled ? SAVING_GRANT : undefined;

  return (
    <SpaceBetween size="m">
      <FormField label="Grantee principal" errorText={errors?.grantee} stretch>
        <ChoiceSelect<PrincipalChoice>
          source={principals}
          connection={connection}
          things="principals"
          placeholder="Choose a grantee principal"
          held={held}
          selectRef={grantee}
          invalid={errors?.grantee !== undefined}
          value={draft.grantee}
          onChange={(choice) => onChange({ ...draft, grantee: choice })}
        />
      </FormField>
      <FormField label="Retiring principal - optional" stretch>
        <ChoiceSelect<PrincipalChoice>
          source={principals}
          connection={connection}
          things="principals"
          fixed="None"
          fixedDescription={NO_RETIRING_PRINCIPAL}
          held={held}
          value={draft.retiring}
          onChange={(choice) => onChange({ ...draft, retiring: choice })}
        />
      </FormField>
      <FormField
        label="Allowed operations"
        description={grantOperationsNarrowing(grantKey.spec, grantKey.usage)}
        errorText={errors?.operations}
        stretch
      >
        <ChoiceMultiselect<GrantOperation>
          source={operationChoices(endpoint, grantKey)}
          connection={connection}
          things="operations"
          placeholder="Choose operations"
          held={held}
          multiselectRef={operations}
          invalid={errors?.operations !== undefined}
          lockedBy={grantKey.spec === undefined || grantKey.usage === undefined ? 'the key' : undefined}
          value={draft.operations}
          onChange={(chosen) => onChange({ ...draft, operations: chosen })}
        />
      </FormField>
      <FormField label="Grant name - optional" constraintText={NAME_CONSTRAINT} errorText={errors?.name} stretch>
        <Input
          ref={name}
          value={draft.name}
          disabled={disabled}
          invalid={errors?.name !== undefined}
          spellcheck={false}
          autoComplete={false}
          onChange={({ detail }) => onChange({ ...draft, name: detail.value })}
        />
      </FormField>
    </SpaceBetween>
  );
}
