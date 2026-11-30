import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import Tiles from '@cloudscape-design/components/tiles';
import type { StateMachineType } from '@aws-sdk/client-sfn';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { RoleChoice } from '../../../components/role-choices';
import { TagEditor, type TagEditorRef } from '../../../components/tag-editor';
import { validateTags, type Tag } from '../../../components/tags';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { DefinitionField } from '../components/definition-field';
import { EncryptionField } from '../components/encryption-field';
import { RoleField } from '../components/role-field';
import { CREATE_OPERATIONS } from '../create-api';
import { AWS_OWNED, customerKeyOf, encryptionErrors, type EncryptionValue } from '../encryption';
import { CREATE_STATE_MACHINE_TITLE, machineHref, START_DEFINITION, STATE_MACHINES_PATH } from '../format';
import { definitionError } from '../json-text';
import { NAME_RULE, nameError } from '../name-rule';
import { useCreateStateMachine } from '../queries';

// S2, "Create state machine" (issue 86, requirement "The forms", design task 2): the name, the type, the definition
// with "Format" and "Check definition", the role chosen from the emulator's IAM, the encryption and the tags. The
// fields are checked before anything is sent; then the name check, and `CreateStateMachine` only when the name is free,
// since the emulator answers a create of a name it holds by returning the existing machine. On success the new
// machine's page opens with the flash handed over. A failure stays on the form with every field as entered.

const CREATE = 'Create';
const CREATING = 'Creating';

const TYPE_ITEMS: { value: StateMachineType; label: string; description: string }[] = [
  {
    value: 'STANDARD',
    label: 'Standard',
    description: "Each execution is kept: it is listed on the state machine's page with its status and history.",
  },
  {
    value: 'EXPRESS',
    label: 'Express',
    description:
      'Executions are not kept: Studio starts one and shows its result when it ends. The emulator lists no executions of an Express state machine.',
  },
];

interface MachineForm {
  name: string;
  type: StateMachineType;
  definition: string;
  role: RoleChoice | undefined;
  encryption: EncryptionValue;
  tags: Tag[];
}

const START: MachineForm = {
  name: '',
  type: 'STANDARD',
  definition: START_DEFINITION,
  role: undefined,
  encryption: AWS_OWNED,
  tags: [],
};

/** Whether anything differs from how the form opened (`aws-area.md`, entry 5). */
function differs(form: MachineForm): boolean {
  return (
    form.name !== START.name ||
    form.type !== START.type ||
    form.definition !== START.definition ||
    form.role !== undefined ||
    form.encryption.type !== START.encryption.type ||
    form.encryption.key !== undefined ||
    form.encryption.reusePeriod !== '' ||
    form.tags.length > 0
  );
}

/** What the name's field says of a name the emulator holds. */
function heldMessage(name: string): string {
  return `A state machine named ${name} already exists. Creating it again would return the existing one.`;
}

export function CreateStateMachinePage({ connection }: ScreenPageProps) {
  useShowsResources('state machines');
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const create = useCreateStateMachine(engineOrigin);

  const [form, setForm] = useState<MachineForm>(START);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  // The name the emulator was found to hold; said at the name's field while the name is unchanged.
  const [held, setHeld] = useState<string>();
  const [askDiscard, setAskDiscard] = useState(false);
  const inFlight = useRef(false);

  const nameInput = useRef<InputProps.Ref>(null);
  const definitionInput = useRef<TextareaProps.Ref>(null);
  const roleSelect = useRef<SelectProps.Ref>(null);
  const keySelect = useRef<SelectProps.Ref>(null);
  const reusePeriodInput = useRef<InputProps.Ref>(null);
  const tagEditor = useRef<TagEditorRef>(null);

  const nameMessage = nameError(form.name) ?? (held === form.name ? heldMessage(form.name) : undefined);
  const definitionMessage = definitionError(form.definition);
  const roleMessage = form.role === undefined ? 'Choose a role.' : undefined;
  const encryption = encryptionErrors(form.encryption);
  const tagErrors = validateTags(form.tags, { allowAwsPrefix: true });
  const unavailable = failure?.kind === 'not-implemented' && failure.operation === CREATE_OPERATIONS.createStateMachine;
  const feedback = failure && actionFailureItem(failure, failure.operation, engineOrigin);

  function change(patch: Partial<MachineForm>) {
    if (!inFlight.current) setForm((current) => ({ ...current, ...patch }));
  }

  function leave() {
    void navigate(STATE_MACHINES_PATH);
  }

  /** Focuses the first field that fails its check; whether one did. */
  function focusFirstError(): boolean {
    if (nameError(form.name) !== undefined) {
      nameInput.current?.focus();
      return true;
    }
    if (definitionMessage !== undefined) {
      definitionInput.current?.focus();
      return true;
    }
    if (roleMessage !== undefined) {
      roleSelect.current?.focus();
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
    const invalidTag = tagErrors.rows.findIndex(({ key, value }) => key !== undefined || value !== undefined);
    if (invalidTag >= 0) {
      tagEditor.current?.focus(invalidTag, tagErrors.rows[invalidTag]?.key ? 'key' : 'value');
      return true;
    }
    return tagErrors.limit !== undefined;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    if (focusFirstError()) return;
    const { role } = form;
    if (role === undefined) return;
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_OPERATIONS.listStateMachines });
      return;
    }

    const signal = pageSignal();
    const name = form.name;
    const customerKey = customerKeyOf(form.encryption);
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setHeld(undefined);
    let result;
    try {
      result = await create(
        {
          name,
          definition: form.definition,
          roleArn: role.arn,
          type: form.type,
          ...(customerKey === undefined ? {} : { customerKey }),
          tags: form.tags,
        },
        signal,
      );
    } catch (error) {
      if (signal.aborted) return;
      inFlight.current = false;
      setPending(false);
      setFailure(failureOf(error, CREATE_OPERATIONS.createStateMachine));
      return;
    }
    if (signal.aborted) return;
    if (result.kind === 'held') {
      inFlight.current = false;
      setPending(false);
      setHeld(name);
      nameInput.current?.focus();
      return;
    }
    flash.handOver(machineHref(result.arn), [
      {
        type: 'success',
        content: (
          <>
            State machine <NameText name={name} /> created.
          </>
        ),
      },
    ]);
  }

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={<Header variant="h1">{CREATE_STATE_MACHINE_TITLE}</Header>}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (differs(form)) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                formAction="submit"
                loading={pending}
                loadingText={CREATING}
                disabled={unavailable}
              >
                {CREATE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Details</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Name"
                  constraintText={NAME_RULE}
                  errorText={tried || held === form.name ? nameMessage : undefined}
                >
                  <Input
                    ref={nameInput}
                    ariaRequired
                    value={form.name}
                    readOnly={pending}
                    invalid={(tried || held === form.name) && nameMessage !== undefined}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => change({ name: detail.value })}
                  />
                </FormField>
                <FormField label="Type">
                  <Tiles
                    value={form.type}
                    items={TYPE_ITEMS}
                    readOnly={pending}
                    onChange={({ detail }) => change({ type: detail.value as StateMachineType })}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Definition</Header>}>
              <DefinitionField
                engineOrigin={engineOrigin}
                value={form.definition}
                onChange={(definition) => change({ definition })}
                type={form.type}
                errorText={tried ? definitionMessage : undefined}
                disabled={pending}
                textareaRef={definitionInput}
              />
            </Container>
            <Container header={<Header variant="h2">Permissions</Header>}>
              <RoleField
                connection={connection}
                value={form.role}
                onChange={(role) => change({ role })}
                errorText={tried ? roleMessage : undefined}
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
            <Container header={<Header variant="h2">Tags - optional</Header>}>
              <TagEditor
                ref={tagEditor}
                tags={form.tags}
                errors={tried ? tagErrors : undefined}
                disabled={pending}
                onChange={(tags) => change({ tags })}
              />
            </Container>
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
