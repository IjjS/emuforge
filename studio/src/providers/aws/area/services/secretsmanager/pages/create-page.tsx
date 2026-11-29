import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { FileUploadProps } from '@cloudscape-design/components/file-upload';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import { LifecycleFeedback } from '../components/lifecycle/lifecycle-feedback';
import {
  DEFAULT_KEY_DESCRIPTION,
  EMPTY_SECRET_DRAFT,
  hasValue,
  isValidSecretName,
  KEY_FIELD_DESCRIPTION,
  missingValueMessage,
  NAME_CONSTRAINT,
  secretValueInput,
  type SecretDraft,
} from '../components/lifecycle/secret-draft';
import { SecretValueFields } from '../components/lifecycle/secret-value-fields';
import { useLifecycleAction } from '../components/lifecycle/use-lifecycle-action';
import { CREATE_SECRET, createSecret, GET_RANDOM_PASSWORD, getRandomPassword } from '../lifecycle-api';
import { SECRETS_PATH, secretPath } from '../paths';
import { useRefreshSecretReads } from '../queries';

export function CreateSecretPage({ connection }: { connection: AreaConnection }) {
  useShowsResources('secrets');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const refresh = useRefreshSecretReads();
  const action = useLifecycleAction(connection);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [key, setKey] = useState<KmsKeyChoice>();
  const [tags, setTags] = useState<TagRow[]>([]);
  // The checks show once "Store a secret" has been pressed.
  const [tried, setTried] = useState(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const textRef = useRef<TextareaProps.Ref>(null);
  const fileRef = useRef<FileUploadProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const tagCheck = checkTagRows(tags, undefined, { awsPrefix: true });
  const nameError = tried && !isValidSecretName(name) ? NAME_CONSTRAINT : undefined;
  const [draft, setDraft] = useState<SecretDraft>(EMPTY_SECRET_DRAFT);
  const valueError = tried && !hasValue(draft) ? missingValueMessage(draft) : undefined;
  const [asking, setAsking] = useState(false);

  const busy = action.pending !== undefined;
  const dirty =
    name !== '' ||
    description !== '' ||
    key !== undefined ||
    tags.length !== 0 ||
    draft.format !== 'string' ||
    draft.text !== '' ||
    draft.file !== undefined;

  const handleCancel = () => {
    if (dirty) setAsking(true);
    else void navigate(SECRETS_PATH);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setTried(true);
    if (!isValidSecretName(name)) {
      nameRef.current?.focus();
      return;
    }
    if (!hasValue(draft)) {
      if (draft.format === 'string') textRef.current?.focus();
      else fileRef.current?.focus();
      return;
    }
    if (tagCheck.firstInvalid !== undefined) {
      const index = tagCheck.firstInvalid;
      if (tagCheck.errors[index] !== undefined) tagsRef.current?.focusKey(index);
      else tagsRef.current?.focusValue(index);
      return;
    }
    void action.run(
      CREATE_SECRET,
      async (endpoint, signal) =>
        createSecret(
          endpoint,
          {
            Name: name,
            Description: description || undefined,
            KmsKeyId: key?.arn,
            Tags:
              tagCheck.tags.length === 0
                ? undefined
                : tagCheck.tags.map(({ key: Key, value: Value }) => ({ Key, Value })),
            ...(await secretValueInput(draft, signal)),
          },
          signal,
        ),
      (result, endpoint) => {
        const createdName = result.Name ?? name;
        flash.handOver(secretPath(createdName), [{ type: 'success', content: `Secret ${createdName} was stored.` }]);
        refresh(endpoint, createdName);
      },
    );
  };

  const handleGenerate = () => {
    void action.run(
      GET_RANDOM_PASSWORD,
      (endpoint, signal) => getRandomPassword(endpoint, {}, signal),
      (result) => {
        const password = result.RandomPassword;
        if (password === undefined) throw new Error('No password returned.');
        setDraft((current) => ({ ...current, text: password }));
      },
    );
  };

  return (
    <SpaceBetween size="l">
      <Header variant="h1">Store a secret</Header>
      <form onSubmit={handleSubmit}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" formAction="none" disabled={busy} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={action.pending === CREATE_SECRET}
                disabled={busy || action.disabled(CREATE_SECRET)}
              >
                Store a secret
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Name and value</Header>}>
              <SpaceBetween size="m">
                <FormField label="Secret name" constraintText={NAME_CONSTRAINT} errorText={nameError}>
                  <Input
                    ref={nameRef}
                    value={name}
                    disabled={busy}
                    autoComplete={false}
                    onChange={({ detail }) => setName(detail.value)}
                  />
                </FormField>
                <SecretValueFields
                  value={draft}
                  disabled={busy}
                  onChange={setDraft}
                  error={valueError}
                  textRef={textRef}
                  fileRef={fileRef}
                  generate={
                    <Button
                      formAction="none"
                      loading={action.pending === GET_RANDOM_PASSWORD}
                      disabled={busy || action.disabled(GET_RANDOM_PASSWORD)}
                      onClick={handleGenerate}
                    >
                      Generate password
                    </Button>
                  }
                />
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Description and key</Header>}>
              <SpaceBetween size="m">
                <FormField label="Description" constraintText="Optional">
                  <Textarea
                    value={description}
                    disabled={busy}
                    onChange={({ detail }) => setDescription(detail.value)}
                  />
                </FormField>
                <FormField label="KMS key" description={KEY_FIELD_DESCRIPTION} constraintText="Optional">
                  <ChoiceSelect<KmsKeyChoice>
                    source={kmsKeyChoices(connection.engineOrigin, { spec: 'SYMMETRIC_DEFAULT' })}
                    connection={connection}
                    things="KMS keys"
                    ariaLabel="KMS key"
                    fixed="Default key"
                    fixedDescription={DEFAULT_KEY_DESCRIPTION}
                    value={key}
                    onChange={setKey}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={tags}
              onChange={setTags}
              disabled={busy}
              errors={tried ? tagCheck.errors : undefined}
              valueErrors={tried ? tagCheck.valueErrors : undefined}
            />
            {Array.from(action.unavailable, (operation) => (
              <Alert key={operation} type="info" header="Not implemented by the emulator">
                The emulator answered 501 Not Implemented for {operation}.
              </Alert>
            ))}
            {action.failure?.kind !== 'not-implemented' && (
              <LifecycleFeedback action={action} connection={connection} what="Secret operation" />
            )}
          </SpaceBetween>
        </Form>
      </form>
      <DiscardDialog
        visible={asking}
        onAnswer={(answer) => {
          setAsking(false);
          if (answer === 'discard') void navigate(SECRETS_PATH);
        }}
      />
    </SpaceBetween>
  );
}
