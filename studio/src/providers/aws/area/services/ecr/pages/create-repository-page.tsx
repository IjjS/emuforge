import Alert from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { EncryptionFields } from '../components/encryption-fields';
import { RepositoryFormFields, type RepositoryFormFieldsRef } from '../components/repository-form-fields';
import { CREATE_REPOSITORY, createRepository } from '../create-api';
import { REPOSITORIES_PATH, repositoryPath } from '../paths';
import {
  checkRepositoryName,
  checkRepositorySettings,
  createRepositoryInput,
  initialRepositoryForm,
  NAME_RULE,
  repositoryFormDiffers,
} from '../repository-form';

const TITLE = 'Create repository';

export function CreateRepositoryPage({ connection }: ScreenPageProps) {
  useShowsResources('repositories');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const endpoint = connection.engineOrigin;

  const [form, setForm] = useState(initialRepositoryForm);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const inFlight = useRef(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const fieldsRef = useRef<RepositoryFormFieldsRef>(null);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const restoreCancelFocus = useRef(false);

  const { mutability, filters, scanOnPush, tags, encryptionType, kmsKey } = form;
  const settings = { mutability, filters, scanOnPush, tags };
  const nameError = checkRepositoryName(form.name);
  const { filterErrors, tagCheck } = checkRepositorySettings(settings);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CREATE_REPOSITORY, endpoint);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || unavailable) return;
    setTried(true);
    setFailure(undefined);
    if (nameError !== undefined) {
      nameRef.current?.focus();
      return;
    }
    const firstFilter = filterErrors.findIndex((error) => error !== undefined);
    if (firstFilter !== -1) {
      fieldsRef.current?.focusFilter(firstFilter);
      return;
    }
    const firstTag = tagCheck.firstInvalid;
    if (firstTag !== undefined) {
      if (tagCheck.errors[firstTag] !== undefined) fieldsRef.current?.focusKey(firstTag);
      else fieldsRef.current?.focusValue(firstTag);
      return;
    }
    if (endpoint === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_REPOSITORY });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const { repositoryName } = await createRepository(endpoint, createRepositoryInput(form), signal);
      if (!signal.aborted) {
        flash.handOver(repositoryPath(repositoryName), [
          {
            type: 'success',
            content: (
              <>
                Repository <ValueText kind="name" value={repositoryName} /> created.
              </>
            ),
          },
        ]);
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, CREATE_REPOSITORY));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  useEffect(() => {
    if (!asking && restoreCancelFocus.current) {
      restoreCancelFocus.current = false;
      cancelRef.current?.focus();
    }
  }, [asking]);

  function handleCancel() {
    if (repositoryFormDiffers(form)) setAsking(true);
    else void navigate(REPOSITORIES_PATH);
  }

  function handleDiscardAnswer(answer: DiscardAnswer) {
    if (answer === 'discard') void navigate(REPOSITORIES_PATH);
    else restoreCancelFocus.current = true;
    setAsking(false);
  }

  const shownNameError = tried ? nameError : undefined;
  return (
    <SpaceBetween size="l">
      <Header variant="h1">{TITLE}</Header>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText="Creating repository" disabled={unavailable}>
                {TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Repository</Header>}>
              <FormField label="Repository name" constraintText={NAME_RULE} errorText={shownNameError}>
                <Input
                  ref={nameRef}
                  value={form.name}
                  disabled={pending}
                  invalid={shownNameError !== undefined}
                  autoComplete={false}
                  spellcheck={false}
                  onChange={({ detail }) => setForm((current) => ({ ...current, name: detail.value }))}
                />
              </FormField>
            </Container>
            <RepositoryFormFields
              ref={fieldsRef}
              settings={settings}
              onChange={(next) => setForm((current) => ({ ...current, ...next }))}
              disabled={pending}
              filterErrors={tried ? filterErrors : undefined}
              tagCheck={tried ? tagCheck : undefined}
              beforeResourceTags={
                <EncryptionFields
                  encryption={{ encryptionType, kmsKey }}
                  onChange={(next) => setForm((current) => ({ ...current, ...next }))}
                  connection={connection}
                  disabled={pending}
                />
              }
            />
            {feedback && (
              <div role="alert">
                <Alert type={feedback.type} header={feedback.header}>
                  {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                    `${CREATE_REPOSITORY} failed. `}
                  {feedback.content}
                </Alert>
              </div>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
