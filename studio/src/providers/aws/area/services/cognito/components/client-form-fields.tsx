import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { Ref } from 'react';

import {
  FLOW_VALUES,
  flowSentence,
  flowWord,
  isValidityUnit,
  VALIDITY_UNITS,
  type ValidityKind,
} from '../client-format';
import {
  NAME_RULE,
  VALIDITY_EMPTY,
  VALIDITY_RANGES,
  type ClientForm,
  type ClientFormErrors,
  type Validity,
} from '../client-form';

// The fields of the client form (issue 134, requirement "The forms"), shared by S9 and S11. Each rule is shown under
// its field from the start; each flow is described in EmuForge's words.

interface ClientFormFieldsProps {
  form: ClientForm;
  /** The messages to show; none before the form is first tried. */
  errors?: ClientFormErrors | undefined;
  disabled?: boolean;
  /** S11: the client exists. It has no "Generate a client secret" and says whether the client has a secret. */
  existing?: { hasSecret: boolean } | undefined;
  nameRef?: Ref<InputProps.Ref>;
  accessTokenRef?: Ref<InputProps.Ref>;
  idTokenRef?: Ref<InputProps.Ref>;
  refreshTokenRef?: Ref<InputProps.Ref>;
  onChange: (patch: Partial<ClientForm>) => void;
}

const UNIT_OPTIONS: readonly (SelectProps.Option & { value: string })[] = VALIDITY_UNITS.map((unit) => ({
  value: unit,
  label: unit,
}));

function flowOption(value: string) {
  const description = flowSentence(value);
  return {
    value,
    label: flowWord(value),
    ...(description === undefined ? {} : { description }),
    tags: [value],
  };
}

interface ValidityFieldProps {
  label: string;
  kind: ValidityKind;
  validity: Validity;
  error: string | undefined;
  disabled: boolean;
  inputRef?: Ref<InputProps.Ref> | undefined;
  onChange: (validity: Validity) => void;
}

function ValidityField({ label, kind, validity, error, disabled, inputRef, onChange }: ValidityFieldProps) {
  return (
    <FormField label={label} constraintText={`${VALIDITY_EMPTY} From ${VALIDITY_RANGES[kind].text}.`} errorText={error}>
      <Grid gridDefinition={[{ colspan: 6 }, { colspan: 6 }]} disableGutters>
        <Input
          ref={inputRef}
          value={validity.amount}
          inputMode="numeric"
          readOnly={disabled}
          autoComplete={false}
          ariaLabel={`${label} number`}
          invalid={error !== undefined}
          onChange={({ detail }) => onChange({ ...validity, amount: detail.value })}
        />
        <Select
          selectedOption={UNIT_OPTIONS.find((option) => option.value === validity.unit) ?? null}
          options={UNIT_OPTIONS}
          disabled={disabled}
          ariaLabel={`${label} unit`}
          onChange={({ detail }) => {
            const unit = detail.selectedOption.value;
            if (isValidityUnit(unit)) onChange({ ...validity, unit });
          }}
        />
      </Grid>
    </FormField>
  );
}

export function ClientFormFields({
  form,
  errors,
  disabled = false,
  existing,
  nameRef,
  accessTokenRef,
  idTokenRef,
  refreshTokenRef,
  onChange,
}: ClientFormFieldsProps) {
  // A flow the client has is always among the options, even one outside the enumeration.
  const values = [...FLOW_VALUES, ...form.flows.filter((flow) => !FLOW_VALUES.includes(flow))];
  const options = values.map(flowOption);
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">User pool client settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="User pool client name" constraintText={NAME_RULE} errorText={errors?.name}>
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
          {existing === undefined ? (
            <Checkbox
              checked={form.generateSecret}
              disabled={disabled}
              description="The emulator creates a secret for this client. It can be read on the client's page."
              onChange={({ detail }) => onChange({ generateSecret: detail.checked })}
            >
              Generate a client secret
            </Checkbox>
          ) : (
            <div>
              <Box variant="awsui-key-label">Client secret</Box>
              <div>{existing.hasSecret ? 'This client has a secret.' : 'None'}</div>
            </div>
          )}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Authentication flows</Header>}>
        <FormField
          label="Authentication flows"
          description="The flows a sign-in through this client may use."
          errorText={errors?.flows}
        >
          <Multiselect
            selectedOptions={form.flows.map(flowOption)}
            options={options}
            disabled={disabled}
            keepOpen
            placeholder="Choose authentication flows"
            deselectAriaLabel={(option) => `Remove ${option.label ?? option.value ?? ''}`}
            onChange={({ detail }) =>
              onChange({ flows: detail.selectedOptions.flatMap(({ value }) => (value === undefined ? [] : [value])) })
            }
          />
        </FormField>
      </Container>
      <Container header={<Header variant="h2">Token validity</Header>}>
        <SpaceBetween size="l">
          <ValidityField
            label="Access token validity"
            kind="access"
            validity={form.accessToken}
            error={errors?.accessToken}
            disabled={disabled}
            inputRef={accessTokenRef}
            onChange={(accessToken) => onChange({ accessToken })}
          />
          <ValidityField
            label="ID token validity"
            kind="id"
            validity={form.idToken}
            error={errors?.idToken}
            disabled={disabled}
            inputRef={idTokenRef}
            onChange={(idToken) => onChange({ idToken })}
          />
          <ValidityField
            label="Refresh token validity"
            kind="refresh"
            validity={form.refreshToken}
            error={errors?.refreshToken}
            disabled={disabled}
            inputRef={refreshTokenRef}
            onChange={(refreshToken) => onChange({ refreshToken })}
          />
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}
