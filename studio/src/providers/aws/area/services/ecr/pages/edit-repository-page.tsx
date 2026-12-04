import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { UNREADABLE_ANSWER, type RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, ReadFailure, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { RepositoryFormFields, type RepositoryFormFieldsRef } from '../components/repository-form-fields';
import { isRepositoryName, repositoryName, repositoryPath } from '../paths';
import { ECR_KEYS, useRepository, useRepositoryTags } from '../queries';
import { DESCRIBE_REPOSITORIES, LIST_REPOSITORY_TAGS, listRepositoryTags, readRepository } from '../repositories-api';
import type { RepositorySettings } from '../repository-form';
import {
  checkEditSettings,
  repositorySaveCalls,
  repositorySettings,
  saveFailureSentence,
  saveRepository,
  type SaveFailure,
} from '../repository-save';

const TITLE = 'Edit repository';

export function EditRepositoryPage({ connection }: ScreenPageProps) {
  useShowsResources('repositories');
  const [query] = useSearchParams();
  const name = repositoryName(query);
  return <EditRepository key={JSON.stringify([connection.engineOrigin, name])} name={name} connection={connection} />;
}

function EditRepository({ name, connection }: { name: string; connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const repository = useRepository(endpoint, name);
  const found = repository.data?.kind === 'found' ? repository.data.repository : undefined;
  const arn = found?.repositoryArn;
  const tags = useRepositoryTags(endpoint, arn);

  let content;
  if (!isRepositoryName(name) || repository.data?.kind === 'not-found') {
    content = (
      <Container>
        <Box variant="h2">Repository not found</Box>
      </Container>
    );
  } else if (repository.isError || (found !== undefined && arn === undefined)) {
    const failure: RequestFailure = repository.isError
      ? failureOf(repository.error, DESCRIBE_REPOSITORIES)
      : { kind: 'other', operation: DESCRIBE_REPOSITORIES, code: UNREADABLE_ANSWER };
    content = (
      <Container>
        <ReadFailure
          state={readFailureState(failure, connection, 'repository')}
          onRetry={() => void repository.refetch()}
        />
      </Container>
    );
  } else if (tags.isError) {
    content = (
      <Container>
        <ReadFailure
          state={readFailureState(failureOf(tags.error, LIST_REPOSITORY_TAGS), connection, 'resource tags')}
          onRetry={() => void tags.refetch()}
        />
      </Container>
    );
  } else if (endpoint !== undefined && found !== undefined && arn !== undefined && tags.data !== undefined) {
    content = (
      <EditForm
        name={name}
        arn={arn}
        endpoint={endpoint}
        connection={connection}
        initial={repositorySettings(found, tags.data)}
      />
    );
  } else {
    content = (
      <Container>
        <StatusIndicator type="loading">Loading repository</StatusIndicator>
      </Container>
    );
  }

  return (
    <SpaceBetween size="l">
      <Header variant="h1">{TITLE}</Header>
      {content}
    </SpaceBetween>
  );
}

type StartingStateRead = { kind: 'reading' } | { kind: 'failed'; failure: RequestFailure };

interface EditFormProps {
  name: string;
  arn: string;
  endpoint: string;
  connection: AreaConnection;
  initial: RepositorySettings;
}

function EditForm({ name, arn, endpoint, connection, initial }: EditFormProps) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const queryClient = useQueryClient();
  const backToRepository = repositoryPath(name);

  const [starting, setStarting] = useState(initial);
  const [form, setForm] = useState(initial);
  const [reading, setReading] = useState<StartingStateRead>();
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [unchanged, setUnchanged] = useState(false);
  const [failure, setFailure] = useState<SaveFailure>();
  const [unsupported, setUnsupported] = useState(false);
  const inFlight = useRef(false);
  const fieldsRef = useRef<RepositoryFormFieldsRef>(null);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const restoreCancelFocus = useRef(false);

  const calls = repositorySaveCalls(name, arn, starting, form);
  const { filterErrors, tagCheck, unchangedEmptyKey, firstInvalid } = checkEditSettings(starting, form);
  const unavailable = unsupported || reading !== undefined;

  async function readStartingState(signal: AbortSignal) {
    setReading({ kind: 'reading' });
    // Update the starting state together, even when the tags arrive first.
    const [repository, tags] = await Promise.allSettled([
      readRepository(endpoint, name, signal),
      listRepositoryTags(endpoint, arn, signal),
    ]);
    if (signal.aborted) return;
    if (repository.status === 'rejected') {
      setReading({ kind: 'failed', failure: failureOf(repository.reason, DESCRIBE_REPOSITORIES) });
    } else if (repository.value.kind === 'not-found') {
      setReading({
        kind: 'failed',
        failure: { kind: 'other', operation: DESCRIBE_REPOSITORIES, code: 'Repository not found' },
      });
    } else if (tags.status === 'rejected') {
      setReading({ kind: 'failed', failure: failureOf(tags.reason, LIST_REPOSITORY_TAGS) });
    } else {
      setStarting(repositorySettings(repository.value.repository, tags.value));
      setReading(undefined);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || unavailable) return;
    setTried(true);
    setFailure(undefined);
    setUnchanged(false);

    const firstFilter = filterErrors.findIndex((error) => error !== undefined);
    if (firstFilter !== -1) {
      fieldsRef.current?.focusFilter(firstFilter);
      return;
    }
    if (firstInvalid !== -1) {
      if (tagCheck.errors[firstInvalid] !== undefined) fieldsRef.current?.focusKey(firstInvalid);
      else fieldsRef.current?.focusValue(firstInvalid);
      return;
    }
    if (calls.length === 0) {
      setUnchanged(true);
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const result = await saveRepository(endpoint, calls, signal);
      if (signal.aborted) return;
      if (result.kind === 'saved' || result.saved.length > 0) {
        for (const queryKey of [
          ECR_KEYS.repositories,
          ECR_KEYS.repository(endpoint, name),
          ECR_KEYS.repositoryTags(endpoint, arn),
        ]) {
          void queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
        }
      }
      if (result.kind === 'saved') {
        flash.handOver(backToRepository, [
          {
            type: 'success',
            content: (
              <>
                Repository <ValueText kind="name" value={name} /> saved.
              </>
            ),
          },
        ]);
      } else {
        setFailure(result);
        setUnsupported(result.failure.kind === 'not-implemented');
        await readStartingState(signal);
      }
    } catch (error) {
      if (!signal.aborted) throw error;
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
    if (calls.length > 0) setAsking(true);
    else void navigate(backToRepository);
  }

  function handleDiscardAnswer(answer: DiscardAnswer) {
    if (answer === 'discard') void navigate(backToRepository);
    else restoreCancelFocus.current = true;
    setAsking(false);
  }

  function handleChange(next: RepositorySettings) {
    setForm(next);
    setUnsupported(false);
    setUnchanged(false);
  }

  return (
    <>
      <Box variant="p">The name, the URI and the encryption of a repository cannot be changed.</Box>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText="Saving changes" disabled={unavailable}>
                Save changes
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <RepositoryFormFields
              ref={fieldsRef}
              settings={form}
              onChange={handleChange}
              disabled={pending}
              filterErrors={tried ? filterErrors : undefined}
              tagCheck={
                tried
                  ? tagCheck
                  : {
                      ...tagCheck,
                      errors: tagCheck.errors.map((error, index) => (index === unchangedEmptyKey ? error : undefined)),
                      valueErrors: [],
                    }
              }
            />
            {unchanged && <Alert type="info">Nothing was changed.</Alert>}
            {failure && <SaveFeedback result={failure} endpoint={endpoint} />}
            {reading?.kind === 'reading' && (
              <StatusIndicator type="loading">Reading repository and resource tags</StatusIndicator>
            )}
            {reading?.kind === 'failed' && (
              <Container>
                <ReadFailure
                  state={readFailureState(
                    reading.failure,
                    connection,
                    reading.failure.operation === LIST_REPOSITORY_TAGS ? 'resource tags' : 'repository',
                  )}
                  onRetry={() => void readStartingState(pageSignal())}
                />
              </Container>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </>
  );
}

function SaveFeedback({ result, endpoint }: { result: SaveFailure; endpoint: string }) {
  const { failure, saved } = result;
  const feedback = actionFailureItem(failure, failure.operation, endpoint);
  const partial = saved.length > 0;
  const connectionFailure = failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer';
  return (
    <div role="alert">
      <Alert type={feedback.type} header={partial && failure.kind === 'other' ? undefined : feedback.header}>
        {partial ? (
          saveFailureSentence(result)
        ) : (
          <>
            {connectionFailure && `${failure.operation} failed. `}
            {feedback.content}
          </>
        )}
      </Alert>
    </div>
  );
}
