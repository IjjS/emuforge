import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';

import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { WriteRefusal } from '../activity/write-dialog';
import { literalOption } from '../choices/fixed';
import { connectorRoleChoices } from '../choices/sources';
import { clusterPath, CLUSTERS_PATH, REGISTER_CLUSTER_TITLE, type FieldErrors } from '../contracts';
import { focusFirstError } from '../editor/focus-first-error';
import { CreationTagsSection } from '../labels/creation-tags-section';
import { unavailableReason } from '../labels/unavailable-reason';
import { useRegisterCluster, useVisit } from '../queries';
import { receiptNote } from './handoff';
import {
  EMPTY_REGISTRATION,
  isRegistrationChanged,
  PROVIDERS,
  registerInput,
  registrationErrors,
  type RegistrationDraft,
  type RegistrationField,
} from './model';

const PROVIDER_OPTIONS = PROVIDERS.map((provider) => literalOption(provider, 'provider'));

interface ConnectorFieldsProps {
  connection: AreaConnection;
  draft: RegistrationDraft;
  errors: FieldErrors<RegistrationField>;
  onChange: (changes: Partial<RegistrationDraft>) => void;
}

function ConnectorFields({ connection, draft, errors, onChange }: ConnectorFieldsProps) {
  return (
    <SpaceBetween size="l">
      <FormField label="Cluster name" errorText={errors.name}>
        <Input value={draft.name} ariaRequired onChange={({ detail }) => onChange({ name: detail.value })} />
      </FormField>
      <FormField label="Provider" description="Where the cluster runs." errorText={errors.provider}>
        <Select
          options={PROVIDER_OPTIONS}
          selectedOption={PROVIDER_OPTIONS.find(({ value }) => value === draft.provider) ?? null}
          placeholder="Choose a provider"
          triggerVariant="option"
          invalid={errors.provider !== undefined}
          onChange={({ detail }) =>
            onChange({ provider: PROVIDERS.find((provider) => provider === detail.selectedOption.value) })
          }
        />
      </FormField>
      <FormField
        label="Connector role"
        description="Choose a role that trusts ssm.amazonaws.com."
        errorText={errors.role}
      >
        <ChoiceSelect
          source={connectorRoleChoices(connection.engineOrigin)}
          connection={connection}
          things="roles"
          none="No role trusts ssm.amazonaws.com"
          placeholder="Choose a role"
          triggerVariant="option"
          invalid={errors.role !== undefined}
          value={draft.role}
          onChange={(role) => onChange({ role })}
        />
      </FormField>
    </SpaceBetween>
  );
}

export function RegisterForm({ connection }: { connection: AreaConnection }) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const startVisit = useVisit('register');
  const { submit, pending, failure } = useRegisterCluster(connection.engineOrigin);
  const [draft, setDraft] = useState(EMPTY_REGISTRATION);
  const [tried, setTried] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const submitButton = useRef<ButtonProps.Ref>(null);

  const errors = registrationErrors(draft);
  const invalid = Object.keys(errors).length;
  const shownErrors = tried ? errors : {};
  const unavailable = unavailableReason(failure);
  const change = (changes: Partial<RegistrationDraft>) => setDraft((current) => ({ ...current, ...changes }));

  function leave() {
    void navigate(CLUSTERS_PATH);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The Retry of a failed read inside a field submits the form around it.
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter && fields.current?.contains(submitter)) return;
    if (pending || discarding || unavailable !== undefined) return;
    const input = registerInput(draft);
    if (invalid > 0 || input === undefined) {
      flushSync(() => setTried(true));
      if (fields.current) focusFirstError(fields.current);
      return;
    }
    // Enter in a field submits too, and the fields are inert while the request is pending.
    submitButton.current?.focus();
    const isCurrentVisit = startVisit();
    submit(input, (receipt) => {
      if (!isCurrentVisit()) return;
      const { name } = receipt;
      flash.handOver(
        clusterPath(name),
        [
          {
            type: 'success',
            content: (
              <>
                Registered <NameText name={name} />.
              </>
            ),
          },
        ],
        receiptNote(receipt),
      );
    });
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit}>
        <Form
          errorText={
            tried && invalid > 0
              ? `${invalid === 1 ? '1 field needs' : `${String(invalid)} fields need`} attention.`
              : undefined
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (isRegistrationChanged(draft)) setDiscarding(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button
                ref={submitButton}
                variant="primary"
                loading={pending}
                loadingText="Registering the cluster"
                disabled={!pending && unavailable !== undefined}
                disabledReason={unavailable}
              >
                {REGISTER_CLUSTER_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <div ref={fields} inert={pending}>
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Registration</Header>}>
                  <ConnectorFields connection={connection} draft={draft} errors={shownErrors} onChange={change} />
                </Container>
                <CreationTagsSection
                  draft={draft.tags}
                  errors={shownErrors}
                  disabled={pending}
                  onChange={(update) => setDraft((current) => ({ ...current, tags: update(current.tags) }))}
                />
              </SpaceBetween>
            </div>
            {failure !== undefined && (
              <div role="alert">
                <WriteRefusal failure={failure} title="Could not register the cluster." />
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={discarding}
        onAnswer={(answer) => {
          setDiscarding(false);
          if (answer === 'discard') leave();
        }}
      />
    </>
  );
}
