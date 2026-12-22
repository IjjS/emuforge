import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { DiscardDialog } from '../../../components/discard-dialog';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { MAX_TAGS, TAG_LIMIT_MESSAGE } from '../../../components/tags';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { AccountLimits } from '../components/account-limits';
import { CREATE_STREAM, createStream } from '../create-api';
import { modeText } from '../format';
import { useAccountLimits } from '../limits-queries';
import { STREAMS_PATH, streamPath } from '../paths';
import { useInvalidateStreamReads } from '../queries';
import {
  checkStreamForm,
  createStreamInput,
  INITIAL_STREAM_FORM,
  RECORD_SIZE_RULE,
  SHARD_COUNT_RULE,
  STREAM_NAME_RULE,
  streamFormChanged,
  type StreamForm,
} from '../stream-form';

const MODES = [
  { value: 'PROVISIONED', description: 'You set the number of shards.' },
  { value: 'ON_DEMAND', description: 'The emulator sets the number of shards.' },
] as const;
const MODE_ITEMS = MODES.map((mode) => ({ ...mode, label: modeText(mode.value) }));

export function CreateStreamPage({ connection }: ScreenPageProps) {
  useShowsResources('streams');
  const { engineOrigin } = connection;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const invalidate = useInvalidateStreamReads();
  const limits = useAccountLimits(engineOrigin);
  const [form, setForm] = useState(INITIAL_STREAM_FORM);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [refusal, setRefusal] = useState<{ field: 'name' | 'shardCount'; message: string }>();
  const inFlight = useRef(false);
  const nameInput = useRef<InputProps.Ref>(null);
  const shardCountInput = useRef<InputProps.Ref>(null);
  const recordSizeInput = useRef<InputProps.Ref>(null);
  const tagsInput = useRef<TagsFieldRef>(null);
  const { errors, firstInvalid, tags, tagLimit } = checkStreamForm(form);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CREATE_STREAM, engineOrigin);
  const emulatorStatus =
    failure?.kind === 'emulator-did-not-answer' && connection.result?.kind === 'emulator-unreachable'
      ? readFailureState(failure, connection, 'stream').first
      : undefined;

  useEffect(() => {
    if (pending) return;
    if (refusal?.field === 'name') nameInput.current?.focus();
    if (refusal?.field === 'shardCount') shardCountInput.current?.focus();
  }, [pending, refusal]);

  function handleChange(patch: Partial<StreamForm>) {
    if (inFlight.current) return;
    const modeChanged = patch.mode !== undefined && patch.mode !== form.mode;
    if (refusal && (refusal.field in patch || (refusal.field === 'shardCount' && modeChanged))) {
      setRefusal(undefined);
    }
    setForm((current) => ({ ...current, ...patch }));
  }

  function leave() {
    void navigate(STREAMS_PATH);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || unavailable || askDiscard) return;
    setTried(true);
    if (firstInvalid !== undefined) {
      switch (firstInvalid.field) {
        case 'name':
          nameInput.current?.focus();
          break;
        case 'shardCount':
          shardCountInput.current?.focus();
          break;
        case 'recordSize':
          recordSizeInput.current?.focus();
          break;
        case 'tagKey':
          tagsInput.current?.focusKey(firstInvalid.index);
          break;
        case 'tagValue':
          tagsInput.current?.focusValue(firstInvalid.index);
          break;
      }
      return;
    }
    if (engineOrigin === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation: CREATE_STREAM });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setRefusal(undefined);
    try {
      const result = await createStream(engineOrigin, createStreamInput(form), signal);
      if (signal.aborted) return;
      if (result.kind === 'created') {
        invalidate(form.name);
        flash.handOver(streamPath(form.name), [
          {
            type: 'success',
            content: (
              <>
                Stream <ValueText kind="name" value={form.name} /> is being created.
              </>
            ),
          },
        ]);
        return;
      }

      const message = refusalMessage(result.failure);
      if (message && result.kind === 'name-held') {
        setRefusal({ field: 'name', message });
      } else if (message && result.kind === 'shard-limit' && form.mode === 'PROVISIONED') {
        setRefusal({ field: 'shardCount', message });
      } else {
        setFailure(result.failure);
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, CREATE_STREAM));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          header={<Header variant="h1">Create stream</Header>}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (inFlight.current) return;
                  if (streamFormChanged(form)) setAskDiscard(true);
                  else leave();
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" formAction="submit" loading={pending} disabled={unavailable}>
                Create stream
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Stream</Header>}>
              <FormField
                label="Stream name"
                constraintText={STREAM_NAME_RULE}
                errorText={refusal?.field === 'name' ? refusal.message : tried && errors.name}
              >
                <Input
                  ref={nameInput}
                  value={form.name}
                  ariaRequired
                  readOnly={pending}
                  autoComplete={false}
                  spellcheck={false}
                  onChange={({ detail }) => handleChange({ name: detail.value })}
                />
              </FormField>
            </Container>
            <Container header={<Header variant="h2">Capacity</Header>}>
              <SpaceBetween size="l">
                <FormField label="Capacity mode">
                  <RadioGroup
                    items={MODE_ITEMS}
                    value={form.mode}
                    readOnly={pending}
                    onChange={({ detail }) => {
                      const choice = MODES.find(({ value }) => value === detail.value);
                      if (choice !== undefined) handleChange({ mode: choice.value });
                    }}
                  />
                </FormField>
                {form.mode === 'PROVISIONED' && (
                  <FormField
                    label="Shard count"
                    constraintText={SHARD_COUNT_RULE}
                    errorText={refusal?.field === 'shardCount' ? refusal.message : tried && errors.shardCount}
                  >
                    <Input
                      ref={shardCountInput}
                      value={form.shardCount}
                      inputMode="numeric"
                      ariaRequired
                      readOnly={pending}
                      onChange={({ detail }) => handleChange({ shardCount: detail.value })}
                    />
                  </FormField>
                )}
                <FormField
                  label="Largest record size - optional"
                  constraintText={RECORD_SIZE_RULE}
                  errorText={tried && errors.recordSize}
                >
                  <Input
                    ref={recordSizeInput}
                    value={form.recordSize}
                    inputMode="numeric"
                    readOnly={pending}
                    onChange={({ detail }) => handleChange({ recordSize: detail.value })}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <AccountLimits connection={connection} limits={limits} />
            <TagsField
              ref={tagsInput}
              rows={form.tags}
              onChange={(rows) => handleChange({ tags: rows })}
              errors={tried ? tags.errors : undefined}
              valueErrors={tried ? tags.valueErrors : undefined}
              maxRows={MAX_TAGS}
              maxRowsReason={TAG_LIMIT_MESSAGE}
              disabled={pending}
            />
            {tried && tagLimit !== undefined && <Alert type="error">{tagLimit}</Alert>}
            {feedback && (
              <Alert type={feedback.type === 'info' ? 'info' : 'error'} header={emulatorStatus ?? feedback.header}>
                {feedback.content}
              </Alert>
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
