import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { useHeldChoice } from '../../../components/held-choice';
import { kmsKeyChoices } from '../../../components/kms-key-choices';
import { roleChoices } from '../../../components/role-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { TemplateActionFailure } from '../template-feedback';
import type { TemplateFormValue } from '../template-form';

type ChoiceProps<T> = {
  connection: AreaConnection;
  source: ChoiceSource<T>;
  label: string;
  things: string;
  none: string;
  fixed: string;
  fixedDescription: string;
  start: T | undefined;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  disabled: boolean;
  lockedBy?: string | undefined;
};

type ChoicePage<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

function TemplateChoice<T extends { arn: string }>({
  connection,
  source,
  label,
  things,
  none,
  fixed,
  fixedDescription,
  start,
  value,
  onChange,
  disabled,
  lockedBy,
}: ChoiceProps<T>) {
  const [failure, setFailure] = useState<RequestFailure>();
  const unavailable = failure?.kind === 'not-implemented';

  async function readPage(read: () => Promise<ChoicePage<T>>, signal: AbortSignal): Promise<ChoicePage<T>> {
    if (!signal.aborted) setFailure(undefined);
    try {
      const page = await read();
      const readNext = page.readNext;
      return readNext === undefined
        ? page
        : { ...page, readNext: (nextSignal) => readPage(() => readNext(nextSignal), nextSignal) };
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, source.operation));
      throw error;
    }
  }

  const choices = useHeldChoice(
    {
      ...source,
      read: (endpoint, text, token, signal) => readPage(() => source.read(endpoint, text, token, signal), signal),
    },
    start,
    value,
    (a, b) => a.arn === b.arn,
  );

  const absent = failure === undefined && value !== undefined && choices.optionOf(value).description === NOT_IN_LIST;
  let guidance: string | undefined;
  if (failure?.kind === 'engine-did-not-answer') {
    guidance = `${failure.operation} could not be completed. Check the engine connection.`;
  } else if (failure?.kind === 'emulator-did-not-answer') {
    guidance = `${failure.operation} could not be completed. ${failure.message ?? ''} Check the emulator in Connection status.`;
  } else if (failure?.kind === 'other') {
    guidance = `${failure.operation} failed.`;
  }

  return (
    <SpaceBetween size="xs">
      <FormField
        label={label}
        constraintText={
          <>
            {lockedBy !== undefined && <>Choose {lockedBy} first.</>}
            {value !== undefined && lockedBy === undefined && <ValueText kind="address" value={value.arn} />}
            {absent && <div>{NOT_IN_LIST}</div>}
            {guidance && <div>{guidance}</div>}
          </>
        }
      >
        <fieldset disabled={disabled || unavailable} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
          <ChoiceSelect
            key={`${String(unavailable)}:${lockedBy ?? ''}`}
            source={choices}
            connection={connection}
            things={things}
            fixed={fixed}
            fixedDescription={fixedDescription}
            none={none}
            value={value}
            lockedBy={lockedBy}
            onOpen={() => {
              if (!unavailable) setFailure(undefined);
            }}
            onChange={onChange}
          />
        </fieldset>
      </FormField>
      {unavailable && <TemplateActionFailure failure={failure} action={`Load ${things}`} />}
    </SpaceBetween>
  );
}

type FormChoiceProps = {
  connection: AreaConnection;
  start: TemplateFormValue;
  value: TemplateFormValue;
  onChange: (value: TemplateFormValue) => void;
  disabled: boolean;
};

export function TemplateRoleField({ connection, start, value, onChange, disabled }: FormChoiceProps) {
  return (
    <TemplateChoice
      connection={connection}
      source={roleChoices(connection.engineOrigin, ({ name, arn }) => (name === arn ? {} : { description: arn }))}
      label="Custom role"
      things="roles"
      none="No roles found."
      fixed="No role"
      fixedDescription="Omit the role on create or send an empty string to clear it."
      start={start.role}
      value={value.role}
      onChange={(role) => onChange({ ...value, role })}
      disabled={disabled}
    />
  );
}

export function TemplateKeyField({ connection, start, value, onChange, disabled }: FormChoiceProps) {
  return (
    <TemplateChoice
      connection={connection}
      source={kmsKeyChoices(connection.engineOrigin, { spec: 'SYMMETRIC_DEFAULT' })}
      label="KMS key"
      things="enabled symmetric keys"
      none="No enabled symmetric keys found."
      fixed="No key"
      fixedDescription="Send KMS without a key ARN."
      start={start.key}
      value={value.key}
      onChange={(key) => onChange({ ...value, key })}
      disabled={disabled}
      lockedBy={value.encryptionType === 'AES256' ? 'KMS' : undefined}
    />
  );
}
