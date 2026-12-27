import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState, type FormEvent } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { useAnnouncer } from '../../../components/failure-states';
import { entryOutcomes, OPERATIONS } from '../api';
import {
  batchFaults,
  contentOf,
  entriesOf,
  firstBatchFault,
  firstFault,
  publishFaults,
  type PublishFaults,
  type PublishMode,
  type PublishResult,
} from '../publish-form';
import { failureOf, usePublish, usePublishBatch, type PublishSession } from '../queries';
import { BatchEntries, type BatchEntriesRef } from './batch-entries';
import { MessageFields, type MessageFieldsRef } from './message-fields';
import { outcomeWords, PublishResultView } from './publish-result';

// S3's "Publish" tab (issue 536, design task 3; issue 546, R3 and R4): one message sent by "Publish", or the entries
// of a batch sent together by "Publish batch", once `publish-form.ts` finds nothing at fault; "Result" below the form
// says what the emulator answered. The drafts, the publish in flight and the last result are the topic page's, so they
// are kept across its tabs; the developer's text and the emulator's ids are rendered as text only.

export interface PublishTabProps extends PublishSession {
  topicArn: string;
  fifo: boolean;
  contentBasedDeduplication: boolean;
  connection: AreaConnection;
}

const MODES = [
  { value: 'single', label: 'One message', description: 'Send one message to the topic.' },
  { value: 'batch', label: 'Batch of messages', description: 'Send several messages together in one request.' },
];

const SUBMIT: Record<PublishMode, { label: string; busy: string; operation: string }> = {
  single: { label: 'Publish', busy: 'Publishing', operation: OPERATIONS.publish },
  batch: { label: 'Publish batch', busy: 'Publishing batch', operation: OPERATIONS.publishBatch },
};

const NO_FAULTS: PublishFaults = { attributes: [] };
const NONE_TRIED: ReadonlySet<number> = new Set();

/** "Publish": the form, then "Result". */
export function PublishTab({
  topicArn,
  fifo,
  contentBasedDeduplication,
  connection,
  form,
  onFormChange,
  entries,
  onEntriesChange,
  mode,
  onModeChange,
  publishing,
  onPublishStart,
  result,
  onResultChange,
  unavailable,
  snapshot,
}: PublishTabProps) {
  const engineOrigin = connection.engineOrigin;
  const send = usePublish(engineOrigin);
  const sendBatch = usePublishBatch(engineOrigin);
  const [announcement, announce] = useAnnouncer();

  // The messages are shown once the form has been submitted, and follow what is typed after; an entry added later
  // shows its own from the next submit.
  const [tried, setTried] = useState(false);
  const [triedEntries, setTriedEntries] = useState<ReadonlySet<number>>();
  const rules = { fifo, contentBasedDeduplication };
  const entryFaults = batchFaults(entries, rules);

  const messageRef = useRef<MessageFieldsRef>(null);
  const entriesRef = useRef<BatchEntriesRef>(null);

  const submit = SUBMIT[mode];
  const isUnavailable = unavailable.has(submit.operation);

  /** Shows what is at fault and puts the focus there; whether the form may be sent. */
  const check = (): boolean => {
    if (mode === 'single') {
      setTried(true);
      const fault = firstFault(publishFaults(form, rules));
      if (fault !== undefined) {
        messageRef.current?.focus(fault);
      }
      return fault === undefined;
    }
    setTriedEntries(new Set(entries.map((entry) => entry.key)));
    const fault = entries.length === 0 ? 'add' : firstBatchFault(entryFaults);
    if (fault !== undefined) {
      entriesRef.current?.focus(fault);
    }
    return fault === undefined;
  };

  /** One request, never ended by leaving the tab and never sent again. */
  const publishNow = async (): Promise<PublishResult> => {
    const { signal } = new AbortController();
    try {
      if (mode === 'single') {
        return { kind: 'published', published: await send({ topicArn, ...contentOf(form, fifo) }, signal) };
      }
      const outgoing = entriesOf(entries, fifo);
      const answer = await sendBatch({ topicArn, entries: outgoing }, signal);
      return {
        kind: 'batch',
        entries: entryOutcomes(
          outgoing.map((entry) => entry.id),
          answer,
        ),
      };
    } catch (error) {
      return { kind: 'refused', failure: failureOf(error, submit.operation), mode };
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (publishing !== undefined || isUnavailable || !check() || !onPublishStart(mode)) {
      return;
    }
    const outcome = await publishNow();
    onResultChange(outcome);
    announce(outcomeWords(outcome));
  };

  return (
    <SpaceBetween size="l">
      {announcement}
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <Button
              formAction="submit"
              variant="primary"
              loading={publishing !== undefined}
              loadingText={publishing === undefined ? submit.busy : SUBMIT[publishing].busy}
              disabled={isUnavailable}
              disabledReason={`Not implemented by the emulator: ${submit.operation}.`}
            >
              {publishing === undefined ? submit.label : SUBMIT[publishing].busy}
            </Button>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Publish</Header>}>
              <SpaceBetween size="l">
                <FormField label="Messages to send">
                  <RadioGroup
                    value={mode}
                    items={MODES}
                    onChange={({ detail }) => {
                      onModeChange(detail.value === 'batch' ? 'batch' : 'single');
                    }}
                  />
                </FormField>
                {mode === 'single' && (
                  <MessageFields
                    ref={messageRef}
                    form={form}
                    onChange={onFormChange}
                    faults={tried ? publishFaults(form, rules) : NO_FAULTS}
                    rules={rules}
                  />
                )}
              </SpaceBetween>
            </Container>
            {mode === 'batch' && (
              <BatchEntries
                ref={entriesRef}
                entries={entries}
                onChange={onEntriesChange}
                faults={entries.map((entry, index) =>
                  (triedEntries ?? NONE_TRIED).has(entry.key) ? entryFaults[index] : undefined,
                )}
                missing={triedEntries !== undefined && entries.length === 0}
                rules={rules}
              />
            )}
          </SpaceBetween>
        </Form>
      </form>
      <PublishResultView result={result} snapshot={snapshot} topicArn={topicArn} connection={connection} />
    </SpaceBetween>
  );
}
