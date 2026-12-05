import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { MAX_TAGS, TAG_LIMIT_MESSAGE } from '../../../components/tags';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { StreamReadFailure } from '../components/stream-details';
import { CONSUMER_OPERATIONS, registerConsumer } from '../consumer-api';
import {
  checkConsumerForm,
  CONSUMER_NAME_RULE,
  consumerFormChanged,
  INITIAL_CONSUMER_FORM,
  registerConsumerInput,
} from '../consumer-form';
import { isActive, statusText } from '../format';
import { consumerAddress, consumerPath, STREAMS_PATH, streamPath } from '../paths';
import { useInvalidateStreamReads, useStream } from '../queries';

const REGISTER = CONSUMER_OPERATIONS.registerConsumer;

function RegisterConsumerView({ connection, stream }: { connection: AreaConnection; stream: string }) {
  const { engineOrigin } = connection;
  const streamRead = useStream(engineOrigin, stream);
  const parent = streamRead.value?.found === true ? streamRead.value.stream : undefined;
  const active = isActive(parent?.status);
  const navigate = useNavigate();
  const follow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const invalidate = useInvalidateStreamReads();
  const [form, setForm] = useState(INITIAL_CONSUMER_FORM);
  const [tried, setTried] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [nameRefusal, setNameRefusal] = useState<string>();
  const [recheck, setRecheck] = useState<RequestFailure>();
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const tagsInput = useRef<TagsFieldRef>(null);
  const { nameError, tags, tagLimit } = checkConsumerForm(form);
  const pending = registering || recheck !== undefined;
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, REGISTER, engineOrigin);
  const emulatorStatus =
    failure?.kind === 'emulator-did-not-answer' && connection.result?.kind === 'emulator-unreachable'
      ? readFailureState(failure, connection, 'consumer').first
      : undefined;

  if (recheck !== undefined && !streamRead.loading) {
    if (active && recheck.kind === 'other') {
      const message = refusalMessage(recheck);
      setNameRefusal(message === undefined ? recheck.code : `${recheck.code}: ${message}`);
    } else {
      setFailure(recheck);
    }
    setRecheck(undefined);
  }

  useEffect(() => {
    if (nameRefusal !== undefined) nameInput.current?.focus();
  }, [nameRefusal]);

  function leave() {
    void navigate(streamPath(stream));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || pending || unavailable || askDiscard || !active || parent?.arn === undefined) return;
    setTried(true);
    if (nameError !== undefined) {
      nameInput.current?.focus();
      return;
    }
    const invalidTag = tags.firstInvalid;
    if (invalidTag !== undefined && invalidTag < MAX_TAGS) {
      if (tags.errors[invalidTag] !== undefined) tagsInput.current?.focusKey(invalidTag);
      else tagsInput.current?.focusValue(invalidTag);
      return;
    }
    if (tagLimit !== undefined) {
      tagsInput.current?.focusKey(MAX_TAGS);
      return;
    }
    if (engineOrigin === undefined) return;

    const signal = pageSignal();
    inFlight.current = true;
    setRegistering(true);
    setFailure(undefined);
    setNameRefusal(undefined);
    try {
      const input = registerConsumerInput(parent.arn, form);
      const result = await registerConsumer(engineOrigin, input.streamArn, input.name, input.tags, signal);
      if (signal.aborted) return;
      if (result.kind === 'registered') {
        invalidate(stream);
        flash.handOver(consumerPath(stream, input.name), [
          {
            type: 'success',
            content: (
              <>
                Consumer <ValueText kind="name" value={input.name} /> is being registered.
              </>
            ),
          },
        ]);
      } else {
        setRecheck(result.failure);
        streamRead.refresh();
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, REGISTER));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setRegistering(false);
    }
  }

  const heading = (
    <Header
      variant="h1"
      description={
        stream !== '' && (
          <>
            Registers a consumer on stream <ValueText kind="name" value={stream} />.
          </>
        )
      }
    >
      Register consumer
    </Header>
  );

  let readState;
  if (streamRead.failure !== undefined) {
    readState = (
      <StreamReadFailure
        failure={streamRead.failure}
        connection={connection}
        resource="stream"
        onRetry={streamRead.refresh}
      />
    );
  } else if (streamRead.loading) {
    readState = <StatusIndicator type="loading">Loading stream</StatusIndicator>;
  } else if (parent === undefined) {
    readState = (
      <SpaceBetween size="s">
        <Box variant="strong">Stream not found</Box>
        <Link href={STREAMS_PATH} onFollow={follow}>
          Streams
        </Link>
      </SpaceBetween>
    );
  }

  const failureAlert = feedback && (
    <Alert type={feedback.type === 'info' ? 'info' : 'error'} header={emulatorStatus ?? feedback.header}>
      {feedback.content}
    </Alert>
  );

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={heading}
          actions={
            (parent !== undefined || pending) && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  variant="link"
                  formAction="none"
                  disabled={pending}
                  onClick={() => {
                    if (inFlight.current) return;
                    if (consumerFormChanged(form)) setAskDiscard(true);
                    else leave();
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  formAction="submit"
                  loading={pending}
                  disabled={unavailable || (!pending && (!active || parent?.arn === undefined))}
                >
                  Register consumer
                </Button>
              </SpaceBetween>
            )
          }
        >
          <SpaceBetween size="l">
            {readState && (
              <Container>
                <Box textAlign="center">{readState}</Box>
              </Container>
            )}
            {parent !== undefined && !active && (
              <Alert type="info">
                Consumers can be registered only while the stream is active. It is {statusText(parent.status)}.
              </Alert>
            )}
            {parent !== undefined && active && parent.arn === undefined && (
              <Alert type="error">The stream ARN was not returned.</Alert>
            )}
            {(parent !== undefined || pending) && (
              <>
                <Container header={<Header variant="h2">Consumer</Header>}>
                  <FormField
                    label="Consumer name"
                    constraintText={CONSUMER_NAME_RULE}
                    errorText={nameRefusal ?? (tried && nameError)}
                  >
                    <Input
                      ref={nameInput}
                      value={form.name}
                      ariaRequired
                      readOnly={pending}
                      autoComplete={false}
                      spellcheck={false}
                      onChange={({ detail }) => {
                        if (inFlight.current || pending) return;
                        setNameRefusal(undefined);
                        setForm((current) => ({ ...current, name: detail.value }));
                      }}
                    />
                  </FormField>
                </Container>
                <TagsField
                  ref={tagsInput}
                  rows={form.tags}
                  onChange={(rows) => {
                    if (!inFlight.current && !pending) setForm((current) => ({ ...current, tags: rows }));
                  }}
                  errors={tried ? tags.errors : undefined}
                  valueErrors={tried ? tags.valueErrors : undefined}
                  maxRows={MAX_TAGS}
                  maxRowsReason={TAG_LIMIT_MESSAGE}
                  disabled={pending}
                />
                {tried && tagLimit !== undefined && <Alert type="error">{tagLimit}</Alert>}
              </>
            )}
            {failureAlert}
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

export function RegisterConsumerPage({ connection }: ScreenPageProps) {
  useShowsResources('consumers');
  const [query] = useSearchParams();
  const { stream } = consumerAddress(query);
  return <RegisterConsumerView key={stream} connection={connection} stream={stream} />;
}
