import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import type { InputProps } from '@cloudscape-design/components/input';
import type { StateMachineType } from '@aws-sdk/client-sfn';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { RoleChoice } from '../../../components/role-choices';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DefinitionField } from '../components/definition-field';
import { EncryptionField } from '../components/encryption-field';
import { RoleField } from '../components/role-field';
import { AWS_OWNED, customerKeyOf, encryptionErrors, type EncryptionValue } from '../encryption';
import { EDIT_TITLE, machineHref, machinePageTitle, STATE_MACHINES_PATH } from '../format';
import { definitionError } from '../json-text';
import type { StateMachine } from '../machine-api';
import { useStateMachine, useUpdateStateMachine } from '../queries';
import { changesOf, isUnchanged, UPDATE_OPERATIONS, type EditableValues, type EncryptionSetting } from '../update-api';
import { STATE_MACHINES_TITLE } from './state-machine-list-page';

// S4, "Edit state machine" (issue 86, requirement "The forms", design task 4): the definition, the role and the
// encryption start from the machine as `DescribeStateMachine` gave it when the page opened, and "Save" sends only what
// differs from that answer, never from a later read; the definition goes along whenever the encryption changes. A role
// or a key the emulator's lists lack stays chosen. On success S3 opens with the flash handed over. A failure stays on
// the form with every field as entered.

const SAVE = 'Save';
const SAVING = 'Saving';
const DEFINITION_DESCRIPTION =
  'The state machine in the Amazon States Language, as JSON. Format indents the text for editing. The text in the field is what Save sends.';
export const NOTHING_CHANGED = 'Nothing has changed.';

interface EditForm {
  definition: string;
  role: RoleChoice | undefined;
  encryption: EncryptionValue;
}

/** The text after the last `separator` of an ARN, or the whole text when it holds none. */
function lastPart(arn: string, separator: string): string {
  return arn.slice(arn.lastIndexOf(separator) + 1);
}

/** The form's fields as the machine gave them. */
function startOf(machine: StateMachine): EditForm {
  const { encryption, roleArn } = machine;
  let value = AWS_OWNED;
  if (encryption?.type === 'CUSTOMER_MANAGED_KMS_KEY' && encryption.kmsKeyId !== undefined) {
    const key: KmsKeyChoice = {
      id: lastPart(encryption.kmsKeyId, '/'),
      arn: encryption.kmsKeyId,
      aliases: [],
    };
    value = {
      type: 'CUSTOMER_MANAGED_KMS_KEY',
      key,
      reusePeriod: encryption.reusePeriodSeconds === undefined ? '' : String(encryption.reusePeriodSeconds),
    };
  }
  return {
    definition: machine.definition ?? '',
    role: roleArn === undefined ? undefined : { name: lastPart(roleArn, '/'), arn: roleArn },
    encryption: value,
  };
}

function settingOf(value: EncryptionValue): EncryptionSetting {
  const key = customerKeyOf(value);
  if (key === undefined) return { type: 'AWS_OWNED_KEY' };
  return key.reusePeriodSeconds === undefined
    ? { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: key.keyArn }
    : { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: key.keyArn, reusePeriodSeconds: key.reusePeriodSeconds };
}

function valuesOf(form: EditForm): EditableValues {
  return { definition: form.definition, roleArn: form.role?.arn, encryption: settingOf(form.encryption) };
}

function typeOf(machine: StateMachine): StateMachineType {
  return machine.type === 'EXPRESS' ? 'EXPRESS' : 'STANDARD';
}

interface EditFormViewProps {
  connection: AreaConnection;
  arn: string;
  name: string;
  machine: StateMachine;
}

function EditFormView({ connection, arn, name, machine }: EditFormViewProps) {
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const update = useUpdateStateMachine(engineOrigin);

  // The machine as read when the page opened: what every field is compared with, whatever is read later.
  const [start] = useState(() => startOf(machine));
  const [form, setForm] = useState<EditForm>(start);
  const [tried, setTried] = useState(false);
  const [nothing, setNothing] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);

  const definitionInput = useRef<TextareaProps.Ref>(null);
  const roleSelect = useRef<SelectProps.Ref>(null);
  const keySelect = useRef<SelectProps.Ref>(null);
  const reusePeriodInput = useRef<InputProps.Ref>(null);

  const startValues = valuesOf(start);
  const definitionMessage = definitionError(form.definition);
  const encryption = encryptionErrors(form.encryption);
  const unavailable = failure?.kind === 'not-implemented' && failure.operation === UPDATE_OPERATIONS.updateStateMachine;
  const feedback = failure && actionFailureItem(failure, failure.operation, engineOrigin);

  function change(patch: Partial<EditForm>) {
    if (inFlight.current) return;
    setForm((current) => ({ ...current, ...patch }));
    setNothing(false);
  }

  function leave() {
    void navigate(machineHref(arn));
  }

  /** Focuses the first field that fails its check; whether one did. */
  function focusFirstError(): boolean {
    if (definitionMessage !== undefined) {
      definitionInput.current?.focus();
      return true;
    }
    if (encryption.key !== undefined) {
      keySelect.current?.focus();
      return true;
    }
    if (encryption.reusePeriod !== undefined) {
      reusePeriodInput.current?.focus();
      return true;
    }
    return false;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    if (focusFirstError()) return;
    const changes = changesOf(startValues, valuesOf(form));
    if (isUnchanged(changes)) {
      setNothing(true);
      return;
    }
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: UPDATE_OPERATIONS.updateStateMachine });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await update(arn, changes, signal);
    } catch (error) {
      if (signal.aborted) return;
      inFlight.current = false;
      setPending(false);
      setFailure(failureOf(error, UPDATE_OPERATIONS.updateStateMachine));
      return;
    }
    if (signal.aborted) return;
    flash.handOver(machineHref(arn), [
      {
        type: 'success',
        content: (
          <>
            State machine <NameText name={name} /> saved.
          </>
        ),
      },
    ]);
  }

  const changed = !isUnchanged(changesOf(startValues, valuesOf(form)));

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={
            <Header variant="h1">
              {EDIT_TITLE} <NameText name={name} />
            </Header>
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (changed) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                formAction="submit"
                loading={pending}
                loadingText={SAVING}
                disabled={unavailable}
              >
                {SAVE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Definition</Header>}>
              <DefinitionField
                engineOrigin={engineOrigin}
                value={form.definition}
                onChange={(definition) => change({ definition })}
                type={typeOf(machine)}
                errorText={tried ? definitionMessage : undefined}
                disabled={pending}
                description={DEFINITION_DESCRIPTION}
                textareaRef={definitionInput}
              />
            </Container>
            <Container header={<Header variant="h2">Permissions</Header>}>
              <RoleField
                connection={connection}
                value={form.role}
                onChange={(role) => change({ role })}
                selectRef={roleSelect}
                disabled={pending}
              />
            </Container>
            <Container header={<Header variant="h2">Encryption</Header>}>
              <EncryptionField
                connection={connection}
                value={form.encryption}
                onChange={(value) => change({ encryption: value })}
                showErrors={tried}
                keyRef={keySelect}
                reusePeriodRef={reusePeriodInput}
                disabled={pending}
              />
            </Container>
            {nothing && (
              <div role="status">
                <Alert type="info">{NOTHING_CHANGED}</Alert>
              </div>
            )}
            {feedback && failure && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                    `${failure.operation} failed. `}
                  {feedback.content}
                </Alert>
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {askDiscard && (
        <DiscardDialog
          visible
          onAnswer={(answer) => {
            setAskDiscard(false);
            if (answer === 'discard') leave();
          }}
        />
      )}
    </>
  );
}

/** `/aws/states/state-machines/machine/{arn}/edit`: the machine read once on opening, then the form over it. */
export function EditStateMachinePage({ connection, params }: ScreenPageProps) {
  useShowsResources('state machines');
  const arn = params['arn'] ?? '';
  const name = machinePageTitle(arn);
  const handleFollow = useFollow();
  const read = useStateMachine(connection.engineOrigin, arn);

  // The first answer that found the machine is the one the form starts from; a later read is not used.
  const [opened, setOpened] = useState<StateMachine>();
  const found = read.value?.kind === 'found' ? read.value.machine : undefined;
  if (opened === undefined && found !== undefined) setOpened(found);

  const failure =
    opened === undefined && read.failure ? readFailureState(read.failure, connection, 'state machine') : undefined;
  const missing = opened === undefined && read.value?.kind === 'not-found' ? read.value : undefined;
  const [announcement, announce] = useAnnouncer();
  const message = failure?.firstText ?? (missing ? 'State machine not found' : '');
  useEffect(() => {
    announce(message);
  }, [announce, message]);

  if (opened !== undefined) {
    return (
      <>
        <EditFormView connection={connection} arn={arn} name={name} machine={opened} />
        {announcement}
      </>
    );
  }
  return (
    <SpaceBetween size="l">
      <Header variant="h1">
        {EDIT_TITLE} <NameText name={name} />
      </Header>
      <Container>
        {failure !== undefined ? (
          <ReadFailure state={failure} onRetry={read.refresh} />
        ) : missing !== undefined ? (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xxs">
              <Box variant="strong" color="inherit">
                State machine not found
              </Box>
              {missing.message !== undefined && (
                <Box variant="p" color="inherit">
                  <ValueText kind="text" value={missing.message} />
                </Box>
              )}
              <Link href={STATE_MACHINES_PATH} onFollow={handleFollow}>
                View {STATE_MACHINES_TITLE.toLowerCase()}
              </Link>
            </SpaceBetween>
          </Box>
        ) : (
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading state machine</StatusIndicator>
          </Box>
        )}
      </Container>
      {announcement}
    </SpaceBetween>
  );
}
