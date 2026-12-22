import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CONDITION_FIELDS, PERMISSION_FIELDS, permissionFieldError, type PermissionDraft } from '../policy-form';

const OMITTED = { value: 'omit', label: 'No condition', description: 'Leave this condition out.' };
const AUTH_TYPES = [
  OMITTED,
  { value: 'NONE', label: 'NONE', description: 'Require the URL auth type to be NONE.' },
  { value: 'AWS_IAM', label: 'AWS_IAM', description: 'Require the URL auth type to be AWS_IAM.' },
] satisfies SelectProps.Option[];
const URL_INVOCATION = [
  OMITTED,
  { value: 'true', label: 'True', description: 'Require invocation through a function URL.' },
  { value: 'false', label: 'False', description: 'Require invocation without a function URL.' },
] satisfies SelectProps.Option[];

export function PermissionAddFields({
  draft,
  pending,
  checked,
  onChange,
  onFieldRef,
}: {
  draft: PermissionDraft;
  pending: boolean;
  checked: boolean;
  onChange: (draft: PermissionDraft) => void;
  onFieldRef: (key: keyof PermissionDraft, input: InputProps.Ref | null) => void;
}) {
  const textFields = (fields: typeof PERMISSION_FIELDS) =>
    fields.map((field) => {
      const { key, label, constraint, description } = field;
      const error = checked ? permissionFieldError(field, draft[key]) : undefined;
      return (
        <FormField
          key={key}
          label={label}
          description={description}
          constraintText={constraint?.text}
          errorText={error}
        >
          <Input
            ref={(input) => onFieldRef(key, input)}
            value={draft[key]}
            disabled={pending}
            invalid={error !== undefined}
            onChange={({ detail }) => onChange({ ...draft, [key]: detail.value })}
          />
        </FormField>
      );
    });
  const authValue = AUTH_TYPES.find(({ value }) => value === draft.FunctionUrlAuthType) ?? OMITTED;
  const viaUrl = URL_INVOCATION.find(({ value }) => value === String(draft.InvokedViaFunctionUrl)) ?? OMITTED;
  return (
    <SpaceBetween size="l">
      <SpaceBetween size="m">{textFields(PERMISSION_FIELDS)}</SpaceBetween>
      <SpaceBetween size="m">
        <Box variant="h3">Conditions (optional)</Box>
        {textFields(CONDITION_FIELDS)}
        <FormField label="Function URL auth type">
          <Select
            options={AUTH_TYPES}
            selectedOption={authValue}
            disabled={pending}
            onChange={({ detail: { selectedOption } }) => {
              const value = selectedOption.value;
              onChange({ ...draft, FunctionUrlAuthType: value === 'NONE' || value === 'AWS_IAM' ? value : undefined });
            }}
          />
        </FormField>
        <FormField label="Invoked via function URL">
          <Select
            options={URL_INVOCATION}
            selectedOption={viaUrl}
            disabled={pending}
            onChange={({ detail: { selectedOption } }) => {
              const value = selectedOption.value;
              onChange({ ...draft, InvokedViaFunctionUrl: value === 'omit' ? undefined : value === 'true' });
            }}
          />
        </FormField>
      </SpaceBetween>
    </SpaceBetween>
  );
}
