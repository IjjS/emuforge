import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { useHeldChoice } from '../../../components/held-choice';
import { roleChoices } from '../../../components/role-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { ruleSecretChoices } from '../rule-choices';
import { startingRuleAuthentication, type RuleAuthentication, type StoredAuthentication } from '../rule-form';

interface RuleAuthFieldsProps {
  connection: AreaConnection;
  value: RuleAuthentication;
  onChange: (value: RuleAuthentication) => void;
  stored?: StoredAuthentication;
  disabled?: boolean;
  credentialError?: ReactNode;
}

export function RuleAuthFields({
  connection,
  value,
  onChange,
  stored,
  disabled = false,
  credentialError,
}: RuleAuthFieldsProps) {
  const start = startingRuleAuthentication(stored ?? {});
  const clearsRole = stored?.customRoleArn !== undefined;
  const optional = stored === undefined ? ' - optional' : '';
  return (
    <SpaceBetween size="l">
      <AuthChoice
        connection={connection}
        source={ruleSecretChoices(connection.engineOrigin)}
        label={`Credential ARN${optional}`}
        things="secrets"
        none="No matching secrets"
        fixed={
          stored?.credentialArn === undefined ? { label: 'None', description: 'Omit the credential ARN.' } : undefined
        }
        start={start.credential}
        value={value.credential}
        onChange={(credential) => onChange({ ...value, credential })}
        disabled={disabled}
        error={credentialError}
      />
      <AuthChoice
        connection={connection}
        source={roleChoices(connection.engineOrigin, ({ arn }) => ({ description: arn }))}
        label={`Custom role ARN${optional}`}
        things="roles"
        none="No roles"
        fixed={
          clearsRole
            ? { label: 'No role', description: 'Send an empty custom role ARN.' }
            : { label: 'None', description: 'Omit the custom role ARN.' }
        }
        start={start.role}
        value={value.role}
        onChange={(role) => onChange({ ...value, role })}
        disabled={disabled}
      />
    </SpaceBetween>
  );
}

interface AuthChoiceProps<T> {
  connection: AreaConnection;
  source: ChoiceSource<T>;
  label: string;
  things: string;
  none: string;
  fixed: { label: string; description: string } | undefined;
  start: T | undefined;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  disabled: boolean;
  error?: ReactNode;
}

function AuthChoice<T extends { arn: string }>({
  connection,
  source,
  label,
  things,
  none,
  fixed,
  start,
  value,
  onChange,
  disabled,
  error,
}: AuthChoiceProps<T>) {
  const [failure, setFailure] = useState<RequestFailure>();
  const unavailable = failure?.kind === 'not-implemented';
  const choices = useHeldChoice(
    {
      ...source,
      read: async (endpoint, text, token, signal) => {
        if (!signal.aborted) setFailure(undefined);
        try {
          return await source.read(endpoint, text, token, signal);
        } catch (cause) {
          if (!signal.aborted) setFailure(failureOf(cause, source.operation));
          throw cause;
        }
      },
    },
    start,
    value,
    (a, b) => a.arn === b.arn,
  );

  let guidance: ReactNode;
  if (unavailable) {
    const state = readFailureState(failure, connection, things);
    guidance = (
      <span role="status">
        {state.first}. {state.detail}
      </span>
    );
  } else if (failure?.kind === 'engine-did-not-answer') {
    guidance = `${source.operation} failed. Check the engine.`;
  } else if (failure?.kind === 'emulator-did-not-answer') {
    guidance = `${source.operation} failed. Check the emulator. ${failure.message}`;
  } else if (failure?.kind === 'other') {
    guidance = `${source.operation} failed.`;
  }

  const selected = value === undefined ? undefined : choices.optionOf(value);
  const description =
    value === undefined ? (
      guidance
    ) : (
      <>
        <Box variant="span" display="block" color="inherit">
          <ValueText kind="address" value={value.arn} />
        </Box>
        {selected?.description === NOT_IN_LIST && (
          <Box variant="span" display="block" color="inherit">
            {NOT_IN_LIST}
          </Box>
        )}
        {guidance}
      </>
    );

  return (
    <FormField label={label} errorText={error} constraintText={description}>
      <fieldset disabled={disabled || unavailable} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
        <ChoiceSelect
          key={String(unavailable)}
          source={choices}
          connection={connection}
          things={things}
          none={none}
          fixed={fixed?.label}
          fixedDescription={fixed?.description}
          invalid={error !== undefined}
          value={value}
          onOpen={() => {
            if (!unavailable) setFailure(undefined);
          }}
          onChange={onChange}
        />
      </fieldset>
    </FormField>
  );
}
