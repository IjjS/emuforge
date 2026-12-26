import type { Expiration, TimeType } from '@aws-sdk/client-acm';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { useShowsResources } from '../../../../components/page-resources';
import { roleChoices, type RoleChoice } from '../../../../components/role-choices';
import { TagsField } from '../../../../components/tags-field';
import { ValueText } from '../../../../components/value-text';
import { checkTagRows, type TagRow } from '../../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../../screens';
import { CREATE_ACME_BINDING_TITLE } from '../../paths';
import { useGuidedSource } from '../shared/guided-source';
import { ScopedCreateForm } from '../validations/scoped-create-form';
import { BINDING_OPERATIONS, createAcmeExternalAccountBinding, type NewBinding } from './api';
import { BINDING_RESULTS } from './results';

const UNITS: readonly { value: TimeType; label: string }[] = [
  { value: 'MINUTES', label: 'Minutes' },
  { value: 'HOURS', label: 'Hours' },
  { value: 'DAYS', label: 'Days' },
];
const WHOLE_NUMBER = 'Enter a whole number of at least 1.';

interface BindingDraft {
  role: RoleChoice | undefined;
  /** Without a unit no expiration is sent, and none is asked for. */
  unit: TimeType | undefined;
  duration: string;
  tags: readonly TagRow[];
}

const EMPTY_DRAFT: BindingDraft = { role: undefined, unit: undefined, duration: '', tags: [] };

interface CheckedExpiration {
  expiration: Expiration | undefined;
  error: string | undefined;
}

/** The pair to send, or why the number typed for the chosen unit cannot be sent. */
function checkExpiration({ unit, duration }: BindingDraft): CheckedExpiration {
  if (unit === undefined) return { expiration: undefined, error: undefined };
  const value = /^\d+$/.test(duration.trim()) ? Number(duration) : 0;
  if (value < 1) return { expiration: undefined, error: WHOLE_NUMBER };
  // A larger one would be sent as another number than the one typed.
  if (!Number.isSafeInteger(value)) return { expiration: undefined, error: 'Enter a smaller whole number.' };
  return { expiration: { Value: value, Type: unit }, error: undefined };
}

function roleFacts({ arn, path, description }: RoleChoice): string {
  return [arn, path, description].filter(Boolean).join(' · ');
}

/** The chosen role in full, which the closed select cuts. */
function ChosenRole({ role: { arn, path, description } }: { role: RoleChoice }) {
  return (
    <>
      Send <ValueText kind="address" value={arn} />.
      {path && (
        <>
          {' '}
          Path <ValueText kind="address" value={path} />.
        </>
      )}
      {description && (
        <>
          {' '}
          <ValueText kind="text" value={description} />
        </>
      )}
    </>
  );
}

interface RoleFieldProps {
  value: RoleChoice | undefined;
  error: string | undefined;
  connection: AreaConnection;
  onChange: (role: RoleChoice | undefined) => void;
}

/** Every held role, also those the emulator will refuse: whether one is trusted is the emulator's to say. */
function RoleField({ value, error, connection, onChange }: RoleFieldProps) {
  const [source, guidance] = useGuidedSource(
    roleChoices(connection.engineOrigin, (role) => ({ description: roleFacts(role) })),
  );
  return (
    <FormField
      label="Role"
      description="The emulator checks the role's trust policy."
      constraintText={guidance ?? (value && <ChosenRole role={value} />)}
      errorText={error}
    >
      <ChoiceSelect
        source={source}
        connection={connection}
        things="roles"
        placeholder="Choose a role"
        none="No roles to choose from."
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

interface ExpirationFieldsProps {
  draft: BindingDraft;
  error: string | undefined;
  readOnly: boolean;
  onChange: (changes: Partial<BindingDraft>) => void;
}

function ExpirationFields({ draft: { unit, duration }, error, readOnly, onChange }: ExpirationFieldsProps) {
  return (
    <SpaceBetween size="l">
      <FormField label="Expiration - optional">
        <RadioGroup
          value={unit ?? ''}
          readOnly={readOnly}
          items={[
            {
              value: '',
              label: 'Omit',
              description: 'Leave the expiration out of the request. No duration is sent.',
            },
            ...UNITS.map(({ value, label }) => ({
              value,
              label,
              description: `Send the duration with ${value} as its unit.`,
            })),
          ]}
          onChange={({ detail }) => {
            const chosen = UNITS.find(({ value }) => value === detail.value)?.value;
            onChange({ unit: chosen, ...(chosen === undefined && { duration: '' }) });
          }}
        />
      </FormField>
      {unit !== undefined && (
        <FormField label="Duration" constraintText={WHOLE_NUMBER} errorText={error}>
          <Input
            value={duration}
            inputMode="numeric"
            autoComplete={false}
            readOnly={readOnly}
            onChange={({ detail }) => onChange({ duration: detail.value })}
          />
        </FormField>
      )}
    </SpaceBetween>
  );
}

export function CreateAcmeBindingPage({ connection }: ScreenPageProps) {
  useShowsResources('ACME external account bindings');
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [tried, setTried] = useState(false);
  const { role } = draft;
  const { expiration, error: expirationError } = checkExpiration(draft);
  const tags = checkTagRows(draft.tags);

  function handleSubmit(): NewBinding | undefined {
    setTried(true);
    if (role === undefined || expirationError !== undefined || tags.firstInvalid !== undefined) return undefined;
    return {
      roleArn: role.arn,
      expiration,
      tags: tags.tags.map(({ key, value }) => ({ key, value: value === '' ? undefined : value })),
    };
  }

  return (
    <ContentLayout header={<Header variant="h1">{CREATE_ACME_BINDING_TITLE}</Header>}>
      <ScopedCreateForm
        kind={BINDING_RESULTS}
        operation={BINDING_OPERATIONS.create}
        connection={connection}
        submitText={CREATE_ACME_BINDING_TITLE}
        pendingText="Creating external account binding…"
        failedTitle="Could not create external account binding."
        dirty={JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT)}
        onSubmit={handleSubmit}
        create={createAcmeExternalAccountBinding}
      >
        {(pending) => {
          const handleChange = (changes: Partial<BindingDraft>) => {
            if (!pending) setDraft((current) => ({ ...current, ...changes }));
          };
          return (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Role</Header>}>
                <RoleField
                  value={role}
                  error={tried && role === undefined ? 'Choose a role.' : undefined}
                  connection={connection}
                  onChange={(chosen) => handleChange({ role: chosen })}
                />
              </Container>
              <Container header={<Header variant="h2">Expiration</Header>}>
                <ExpirationFields
                  draft={draft}
                  error={tried ? expirationError : undefined}
                  readOnly={pending}
                  onChange={handleChange}
                />
              </Container>
              <TagsField
                rows={draft.tags}
                numberRemoveButtons
                errors={tried ? tags.errors : undefined}
                readOnly={pending}
                onChange={(rows) => handleChange({ tags: rows })}
              />
            </SpaceBetween>
          );
        }}
      </ScopedCreateForm>
    </ContentLayout>
  );
}
