import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useImperativeHandle, useRef, type Ref } from 'react';

import { DocumentField } from '../../../../components/document-field';
import { TagsField, type TagsFieldRef } from '../../../../components/tags-field';
import { DESCRIPTION_LIMIT, type InitialSettingsCheck, type InitialSettingsDraft } from './initial-settings';

const POLICY_MODES = [
  { value: 'default', label: 'Use the default key policy', description: 'KMS supplies the initial policy.' },
  { value: 'custom', label: 'Custom key policy', description: 'Supply the initial policy as a JSON document.' },
] as const;

export interface InitialSettingsRef {
  /** Focuses the first field `check` found invalid. */
  focusInvalid: (check: InitialSettingsCheck) => void;
}

interface InitialSettingsFieldsProps {
  value: InitialSettingsDraft;
  onChange: (change: Partial<InitialSettingsDraft>) => void;
  check: InitialSettingsCheck;
  /** The form was submitted once, so what is wrong is said at its field. */
  showErrors: boolean;
  disabled: boolean;
  ref?: Ref<InitialSettingsRef> | undefined;
}

/** The description, tags and policy a new key or replica starts with. */
export function InitialSettingsFields({
  value,
  onChange,
  check,
  showErrors,
  disabled,
  ref,
}: InitialSettingsFieldsProps) {
  const descriptionRef = useRef<TextareaProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const policyRef = useRef<TextareaProps.Ref>(null);
  useImperativeHandle(
    ref,
    () => ({
      focusInvalid: ({ firstInvalid }) => {
        if (firstInvalid?.field === 'description') descriptionRef.current?.focus();
        if (firstInvalid?.field === 'tag') tagsRef.current?.focusKey(firstInvalid.index);
        if (firstInvalid?.field === 'policy') policyRef.current?.focus();
      },
    }),
    [],
  );
  const descriptionError = showErrors ? check.descriptionError : undefined;

  return (
    <SpaceBetween size="l">
      <Container>
        <FormField
          label="Description - optional"
          constraintText={`Up to ${String(DESCRIPTION_LIMIT)} characters.`}
          errorText={descriptionError}
        >
          <Textarea
            ref={descriptionRef}
            value={value.description}
            invalid={descriptionError !== undefined}
            disabled={disabled}
            onChange={({ detail }) => onChange({ description: detail.value })}
          />
        </FormField>
      </Container>
      <TagsField
        ref={tagsRef}
        rows={value.tags}
        errors={showErrors ? check.tagErrors : undefined}
        disabled={disabled}
        guidance="Use each key once, without the aws: prefix. A value can be empty."
        onChange={(tags) => onChange({ tags })}
      />
      <Container header={<Header variant="h2">Key policy</Header>}>
        <SpaceBetween size="l">
          <FormField label="Initial policy">
            <RadioGroup
              value={value.policyMode}
              items={POLICY_MODES.map((mode) => ({ ...mode, disabled }))}
              onChange={({ detail }) =>
                // The bypass belongs to one custom policy and never comes back with the next.
                onChange({ policyMode: detail.value === 'custom' ? 'custom' : 'default', bypassLockoutCheck: false })
              }
            />
          </FormField>
          {value.policyMode === 'custom' && (
            <>
              <DocumentField
                label="Policy document"
                value={value.policyDocument}
                errorText={showErrors ? check.policyError : undefined}
                disabled={disabled}
                rows={12}
                textareaRef={policyRef}
                onChange={(policyDocument) => onChange({ policyDocument })}
              />
              <Checkbox
                checked={value.bypassLockoutCheck}
                disabled={disabled}
                description="This can allow a policy that prevents future policy updates."
                onChange={({ detail }) => onChange({ bypassLockoutCheck: detail.checked })}
              >
                Bypass policy lockout check
              </Checkbox>
            </>
          )}
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}
