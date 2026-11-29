import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { Ref } from 'react';

import type { Tag } from '../../../components/tags';
import { caseSensitivityText, signInText } from '../format';
import {
  MINIMUM_LENGTH_RULE,
  NAME_RULE,
  TEMPORARY_DAYS_RULE,
  type PoolForm,
  type PoolFormErrors,
  type SignIn,
  type Tier,
} from '../pool-form';
import { PoolTagsField, type PoolTagsFieldRef } from './pool-tags-field';

// The fields of the pool form (issue 134, requirement "The forms"), shared by S2 and S4. Each rule is shown under its
// field from the start; each option of a fixed set is described in EmuForge's words.

const SIGN_IN_OPTIONS: readonly (SelectProps.Option & { value: SignIn })[] = [
  { value: 'username', label: 'Username', description: 'Each user has a username of its own.' },
  { value: 'email', label: 'Email', description: "A user's name is an email address." },
  { value: 'phone', label: 'Phone number', description: "A user's name is a phone number." },
  { value: 'both', label: 'Email or phone number', description: "A user's name is either." },
];

const CASE_OPTIONS: readonly (SelectProps.Option & { value: 'sensitive' | 'insensitive' })[] = [
  { value: 'sensitive', label: 'Case sensitive', description: 'Carol and carol are two different usernames.' },
  {
    value: 'insensitive',
    label: 'Not case sensitive',
    description: 'A username is stored in lower case: Carol is stored as carol.',
  },
];

const TIER_OPTIONS: readonly (SelectProps.Option & { value: Tier })[] = [
  { value: 'LITE', label: 'Lite', description: 'The emulator stores the tier as LITE.' },
  { value: 'ESSENTIALS', label: 'Essentials', description: 'The emulator stores the tier as ESSENTIALS.' },
  { value: 'PLUS', label: 'Plus', description: 'The emulator stores the tier as PLUS.' },
];

interface PoolFormFieldsProps {
  form: PoolForm;
  /** The messages to show; none before the form is first tried. */
  errors?: PoolFormErrors | undefined;
  disabled?: boolean;
  /** S4: the pool's own sign-in and case sensitivity, shown as text since the update cannot change them. */
  signInFixed?: boolean;
  /** The fields the form focuses when it refuses to send, first in error first. */
  nameRef?: Ref<InputProps.Ref>;
  minimumLengthRef?: Ref<InputProps.Ref>;
  temporaryPasswordDaysRef?: Ref<InputProps.Ref>;
  tagsRef?: Ref<PoolTagsFieldRef>;
  onChange: (patch: Partial<PoolForm>) => void;
}

const optionOf = <T extends string>(options: readonly (SelectProps.Option & { value: T })[], value: T) =>
  options.find((option) => option.value === value) ?? null;

export function PoolFormFields({
  form,
  errors,
  disabled = false,
  signInFixed = false,
  nameRef,
  minimumLengthRef,
  temporaryPasswordDaysRef,
  tagsRef,
  onChange,
}: PoolFormFieldsProps) {
  const signInWords = signInText(
    form.signIn === 'username'
      ? []
      : form.signIn === 'email'
        ? ['email']
        : form.signIn === 'phone'
          ? ['phone_number']
          : ['email', 'phone_number'],
  );
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">User pool settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="User pool name" constraintText={NAME_RULE} errorText={errors?.name}>
            <Input
              ref={nameRef}
              ariaRequired
              value={form.name}
              readOnly={disabled}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => onChange({ name: detail.value })}
            />
          </FormField>
          {signInFixed ? (
            <SpaceBetween size="l">
              <div>
                <Box variant="awsui-key-label">Users sign in with</Box>
                <div>{signInWords}</div>
              </div>
              <div>
                <Box variant="awsui-key-label">Usernames</Box>
                <div>{caseSensitivityText(form.caseSensitive)}</div>
              </div>
              <Box color="text-body-secondary">These are set when the user pool is created and cannot be changed.</Box>
            </SpaceBetween>
          ) : (
            <SpaceBetween size="l">
              <FormField label="Users sign in with">
                <Select
                  selectedOption={optionOf(SIGN_IN_OPTIONS, form.signIn)}
                  options={SIGN_IN_OPTIONS}
                  disabled={disabled}
                  onChange={({ detail }) => onChange({ signIn: detail.selectedOption.value as SignIn })}
                />
              </FormField>
              <FormField label="Usernames">
                <Select
                  selectedOption={optionOf(CASE_OPTIONS, form.caseSensitive ? 'sensitive' : 'insensitive')}
                  options={CASE_OPTIONS}
                  disabled={disabled}
                  onChange={({ detail }) => onChange({ caseSensitive: detail.selectedOption.value === 'sensitive' })}
                />
              </FormField>
            </SpaceBetween>
          )}
          <FormField label="Tier">
            <Select
              selectedOption={optionOf(TIER_OPTIONS, form.tier)}
              options={TIER_OPTIONS}
              disabled={disabled}
              onChange={({ detail }) => onChange({ tier: detail.selectedOption.value as Tier })}
            />
          </FormField>
          <Checkbox
            checked={form.deletionProtection}
            disabled={disabled}
            description="The emulator refuses to delete the user pool while this is on."
            onChange={({ detail }) => onChange({ deletionProtection: detail.checked })}
          >
            Deletion protection
          </Checkbox>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Password policy</Header>}>
        <SpaceBetween size="l">
          <FormField label="Minimum length" constraintText={MINIMUM_LENGTH_RULE} errorText={errors?.minimumLength}>
            <Input
              ref={minimumLengthRef}
              value={form.minimumLength}
              inputMode="numeric"
              readOnly={disabled}
              autoComplete={false}
              onChange={({ detail }) => onChange({ minimumLength: detail.value })}
            />
          </FormField>
          <SpaceBetween size="xs">
            <Checkbox
              checked={form.requireUppercase}
              disabled={disabled}
              onChange={({ detail }) => onChange({ requireUppercase: detail.checked })}
            >
              Require upper case letters
            </Checkbox>
            <Checkbox
              checked={form.requireLowercase}
              disabled={disabled}
              onChange={({ detail }) => onChange({ requireLowercase: detail.checked })}
            >
              Require lower case letters
            </Checkbox>
            <Checkbox
              checked={form.requireNumbers}
              disabled={disabled}
              onChange={({ detail }) => onChange({ requireNumbers: detail.checked })}
            >
              Require numbers
            </Checkbox>
            <Checkbox
              checked={form.requireSymbols}
              disabled={disabled}
              onChange={({ detail }) => onChange({ requireSymbols: detail.checked })}
            >
              Require symbols
            </Checkbox>
          </SpaceBetween>
          <FormField
            label="Temporary password valid for (days)"
            constraintText={TEMPORARY_DAYS_RULE}
            errorText={errors?.temporaryPasswordDays}
          >
            <Input
              ref={temporaryPasswordDaysRef}
              value={form.temporaryPasswordDays}
              inputMode="numeric"
              readOnly={disabled}
              autoComplete={false}
              onChange={({ detail }) => onChange({ temporaryPasswordDays: detail.value })}
            />
          </FormField>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Tags - optional</Header>}>
        <PoolTagsField
          ref={tagsRef}
          tags={form.tags}
          errors={errors?.tags}
          disabled={disabled}
          onChange={(tags: Tag[]) => onChange({ tags })}
        />
      </Container>
    </SpaceBetween>
  );
}
