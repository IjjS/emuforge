import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import RadioGroup from '@cloudscape-design/components/radio-group';
import { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Tiles from '@cloudscape-design/components/tiles';
import Toggle from '@cloudscape-design/components/toggle';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { ChoiceSelect } from '../../../components/choice-select';
import { actionFailureItem } from '../../../components/failure-states';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { noQueuesText, queueChoices, type QueueItem } from '../../../components/queue-topic-choices';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { OPERATIONS, type NewQueue } from '../api';
import { actionFailureOf } from '../components/page-signal';
import {
  MAX_TAGS,
  MAX_TAGS_REASON,
  maxReceives,
  maxReceivesMessage,
  maximumMessageSize,
  maximumMessageSizeMessage,
  queueNameMessage,
  queuePath,
  QUEUES_PATH,
  TAG_RULES,
  type QueueEncryption,
  type QueueKind,
} from '../format';
import { useCreateQueue } from '../queries';

// SQS's "Create queue", S3 (issue 489, design task 6; issue 681, Q1): a standard or a FIFO queue, a FIFO queue's
// content-based deduplication, optionally a dead-letter queue of the same type chosen from the emulator's queues with
// its maximum receives, a maximum message size, the queue's encryption and its tags. Every other setting stays the
// emulator's default. The name is checked by the emulator's own rules before anything is sent; on submit
// `GetQueueUrl` asks whether the name is taken, since the emulator answers a taken name with the same attributes as a
// success, and only then is `CreateQueue` sent. What is typed lives in this page alone.

/** The page's title, its `h1`, its last crumb and its submit button. */
export const CREATE_QUEUE_TITLE = 'Create queue';

const DESCRIPTION = "Creates a queue with the emulator's default settings, except for what you set below.";
const NAME_RULE =
  "1 to 80 characters: letters, numbers, hyphens (-) and underscores (_). A FIFO queue's name ends with .fifo, counted in the 80.";
const MAX_RECEIVES_RULE =
  'From 1 to 1000. A message received this many times without being deleted moves to the dead-letter queue.';
const CHOOSE_DEAD_LETTER = 'Choose a dead-letter queue.';
const CHOOSE_KEY = 'Choose a KMS key.';
const SIZE_RULE = "In bytes, 1024 to 1048576. Empty: the emulator's own, 1048576.";
const KEY_DESCRIPTION =
  'Only enabled symmetric keys: the emulator refuses a message sent under a disabled key, a key pending deletion and a key that is not symmetric.';

const ENCRYPTION_ITEMS = [
  {
    value: 'managed',
    label: 'SQS managed key',
    description: 'Nothing is sent. The queue reports SQS managed encryption.',
  },
  { value: 'kms', label: 'KMS key', description: 'The queue reports the chosen key.' },
  { value: 'none', label: 'None', description: 'The queue reports no encryption.' },
];
const CREATING = 'Creating the queue';

const TYPE_ITEMS = [
  { value: 'standard', label: 'Standard', description: 'Its name does not end with .fifo.' },
  {
    value: 'fifo',
    label: 'FIFO',
    description: 'Its name ends with .fifo, and each message is sent with a message group ID.',
  },
];

interface CreateForm {
  name: string;
  kind: QueueKind;
  deduplication: boolean;
  deadLetterOn: boolean;
  deadLetter: QueueItem | undefined;
  maxReceives: string;
  maxSize: string;
  encryption: QueueEncryption;
  key: KmsKeyChoice | undefined;
  tags: TagRow[];
}

const START: CreateForm = {
  name: '',
  kind: 'standard',
  deduplication: false,
  deadLetterOn: false,
  deadLetter: undefined,
  maxReceives: '10',
  maxSize: '',
  encryption: 'managed',
  key: undefined,
  tags: [],
};

/** Whether anything differs from what the form showed when it opened (`aws-area.md`, entry 5). */
function differs(form: CreateForm): boolean {
  return (
    form.name !== START.name ||
    form.kind !== START.kind ||
    form.deduplication !== START.deduplication ||
    form.deadLetterOn !== START.deadLetterOn ||
    form.deadLetter !== undefined ||
    form.maxReceives !== START.maxReceives ||
    form.maxSize !== START.maxSize ||
    form.encryption !== START.encryption ||
    form.key !== undefined ||
    form.tags.length !== 0
  );
}

interface Messages {
  name?: string;
  deadLetter?: string;
  maxReceives?: string;
  maxSize?: string;
  key?: string;
}

function messagesOf(form: CreateForm): Messages {
  const messages: Messages = {};
  const name = queueNameMessage(form.name, form.kind);
  if (name !== undefined) {
    messages.name = name;
  }
  if (form.deadLetterOn) {
    if (form.deadLetter === undefined) {
      messages.deadLetter = CHOOSE_DEAD_LETTER;
    }
    const receives = maxReceivesMessage(form.maxReceives);
    if (receives !== undefined) {
      messages.maxReceives = receives;
    }
  }
  const size = maximumMessageSizeMessage(form.maxSize);
  if (size !== undefined) {
    messages.maxSize = size;
  }
  if (form.encryption === 'kms' && form.key === undefined) {
    messages.key = CHOOSE_KEY;
  }
  return messages;
}

/** The kind's word in the dead-letter field's description. */
function kindWord(kind: QueueKind): string {
  return kind === 'fifo' ? 'FIFO' : 'standard';
}

/**
 * `/aws/sqs/queues/create`. "Create queue" checks the fields, then asks `GetQueueUrl` of the name and sends
 * `CreateQueue` only when the emulator holds no queue of it; once created, the new queue's page opens with "Created
 * queue {name}". A failure of either stays on the form with what was entered, and takes the focus.
 */
export function CreateQueuePage({ connection }: ScreenPageProps) {
  useShowsResources('queues');
  const navigate = useNavigate();
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const engineOrigin = connection.engineOrigin;
  const create = useCreateQueue(engineOrigin);

  const [form, setForm] = useState<CreateForm>(START);
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState<string>();
  const [failure, setFailure] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  // The name of a dead-letter queue a change of Type cleared, told at its field until another is chosen.
  const [clearedName, setClearedName] = useState<string>();

  const nameRef = useRef<InputProps.Ref>(null);
  const deadLetterRef = useRef<SelectProps.Ref>(null);
  const maxReceivesRef = useRef<InputProps.Ref>(null);
  const maxSizeRef = useRef<InputProps.Ref>(null);
  const keyRef = useRef<SelectProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const tagCheck = checkTagRows(form.tags, undefined, TAG_RULES);
  const failureRef = useRef<AlertProps.Ref>(null);

  // A press while an earlier one is in flight sends nothing; the requests stop when the page is left.
  const busy = useRef(false);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      inFlight.current?.abort();
    },
    [],
  );

  // A failure takes the focus when it is shown, so a screen reader reads it at once (issue 492's pattern).
  useEffect(() => {
    if (failure !== undefined) {
      failureRef.current?.focus();
    }
  }, [failure]);

  const change = useCallback((update: Partial<CreateForm>) => {
    setForm((current) => ({ ...current, ...update }));
  }, []);

  const messages = tried ? messagesOf(form) : {};

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    setTried(true);
    setTaken(undefined);
    setFailure(undefined);
    const found = messagesOf(form);
    if (found.name !== undefined) {
      nameRef.current?.focus();
      return;
    }
    if (found.deadLetter !== undefined) {
      deadLetterRef.current?.focus();
      return;
    }
    if (found.maxSize !== undefined) {
      maxSizeRef.current?.focus();
      return;
    }
    if (found.key !== undefined) {
      keyRef.current?.focus();
      return;
    }
    if (found.maxReceives !== undefined) {
      maxReceivesRef.current?.focus();
      return;
    }
    if (tagCheck.firstInvalid !== undefined) {
      const index = tagCheck.firstInvalid;
      if (tagCheck.errors[index] !== undefined) {
        tagsRef.current?.focusKey(index);
      } else {
        tagsRef.current?.focusValue(index);
      }
      return;
    }
    if (engineOrigin === undefined) {
      setFailure(
        actionFailureItem(
          { kind: 'engine-did-not-answer', operation: OPERATIONS.getQueueUrl },
          CREATE_QUEUE_TITLE,
          undefined,
        ),
      );
      return;
    }
    busy.current = true;
    setPending(true);
    const controller = new AbortController();
    inFlight.current = controller;
    const done = () => {
      inFlight.current = null;
      busy.current = false;
      setPending(false);
    };

    const { name, kind, deduplication, deadLetterOn, deadLetter } = form;
    const queue: NewQueue = { name, kind, contentBasedDeduplication: deduplication };
    const receives = maxReceives(form.maxReceives);
    if (deadLetterOn && deadLetter !== undefined && receives !== undefined) {
      queue.deadLetter = { arn: deadLetter.arn, maxReceiveCount: receives };
    }
    const size = maximumMessageSize(form.maxSize);
    if (size !== undefined) {
      queue.maximumMessageSize = size;
    }
    if (form.encryption === 'none') {
      queue.encryption = { kind: 'none' };
    } else if (form.encryption === 'kms' && form.key !== undefined) {
      queue.encryption = { kind: 'kms', keyArn: form.key.arn };
    }
    if (tagCheck.tags.length !== 0) {
      queue.tags = tagCheck.tags;
    }
    try {
      const outcome = await create(queue, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      done();
      if (outcome.outcome === 'taken') {
        setTaken(name);
        nameRef.current?.focus();
        return;
      }
      flash.handOver(queuePath(name), [{ type: 'success', content: `Created queue ${name}` }]);
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      done();
      setFailure(actionFailureItem(actionFailureOf(error, OPERATIONS.createQueue), CREATE_QUEUE_TITLE, engineOrigin));
    }
  };

  // "Cancel" leaves at once while nothing differs from the opening state; otherwise it asks (`aws-area.md`, entry 5).
  const [asking, setAsking] = useState(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) {
      cancelRef.current?.focus();
    }
  }, [kept]);
  const handleCancel = () => {
    if (differs(form)) {
      setAsking(true);
      return;
    }
    void navigate(QUEUES_PATH);
  };
  const handleDiscardAnswer = useCallback(
    (answer: DiscardAnswer) => {
      setAsking(false);
      if (answer === 'discard') {
        void navigate(QUEUES_PATH);
      } else {
        setKept((count) => count + 1);
      }
    },
    [navigate],
  );

  const nameError: ReactNode =
    taken !== undefined && taken === form.name ? (
      <SpaceBetween size="xxxs">
        <span>
          A queue named <ValueText kind="name" value={taken} /> already exists.
        </span>
        <Link href={queuePath(taken)} onFollow={handleFollow}>
          Open <ValueText kind="name" value={taken} />
        </Link>
      </SpaceBetween>
    ) : (
      messages.name
    );

  const chosen = form.deadLetter;
  const deadLetterError = messages.deadLetter;

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={DESCRIPTION}>
        {CREATE_QUEUE_TITLE}
      </Header>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText={CREATING}>
                {CREATE_QUEUE_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Details</Header>}>
              <SpaceBetween size="l">
                <FormField label="Name" constraintText={NAME_RULE} errorText={nameError}>
                  <Input
                    ref={nameRef}
                    value={form.name}
                    invalid={nameError !== undefined}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => {
                      change({ name: detail.value });
                    }}
                  />
                </FormField>
                <FormField label="Type">
                  <Tiles
                    value={form.kind}
                    items={TYPE_ITEMS}
                    onChange={({ detail }) => {
                      const kind = detail.value as QueueKind;
                      if (kind !== form.kind) {
                        // A chosen dead-letter queue is of the other type now: the emulator would refuse it.
                        change({ kind, deadLetter: undefined });
                        setClearedName(form.deadLetterOn ? form.deadLetter?.name : undefined);
                      }
                    }}
                  />
                </FormField>
                {form.kind === 'fifo' && (
                  <Checkbox
                    checked={form.deduplication}
                    description="A message sent without a deduplication ID is given one from its body."
                    onChange={({ detail }) => {
                      change({ deduplication: detail.checked });
                    }}
                  >
                    Content-based deduplication
                  </Checkbox>
                )}
              </SpaceBetween>
            </Container>

            <Container header={<Header variant="h2">Message size and encryption</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Maximum message size - optional"
                  constraintText={SIZE_RULE}
                  errorText={messages.maxSize}
                >
                  <Input
                    ref={maxSizeRef}
                    inputMode="numeric"
                    value={form.maxSize}
                    invalid={messages.maxSize !== undefined}
                    onChange={({ detail }) => {
                      change({ maxSize: detail.value });
                    }}
                  />
                </FormField>
                <FormField label="Encryption">
                  <RadioGroup
                    value={form.encryption}
                    items={ENCRYPTION_ITEMS}
                    onChange={({ detail }) => {
                      change({ encryption: detail.value as QueueEncryption });
                    }}
                  />
                </FormField>
                {form.encryption === 'kms' && (
                  <FormField label="KMS key" description={KEY_DESCRIPTION} errorText={messages.key}>
                    <ChoiceSelect<KmsKeyChoice>
                      source={kmsKeyChoices(engineOrigin, { spec: 'SYMMETRIC_DEFAULT' })}
                      connection={connection}
                      things="KMS keys"
                      placeholder="Choose a KMS key"
                      selectRef={keyRef}
                      invalid={messages.key !== undefined}
                      value={form.key}
                      onChange={(key) => {
                        change({ key });
                      }}
                    />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>

            <Container header={<Header variant="h2">Dead-letter queue</Header>}>
              <SpaceBetween size="l">
                <Toggle
                  checked={form.deadLetterOn}
                  onChange={({ detail }) => {
                    change({ deadLetterOn: detail.checked });
                    setClearedName(undefined);
                  }}
                >
                  Set a dead-letter queue
                </Toggle>
                {form.deadLetterOn && (
                  <SpaceBetween size="l">
                    <FormField
                      label="Dead-letter queue"
                      description={`Only ${kindWord(form.kind)} queues: a dead-letter queue is of the queue's own type.`}
                      errorText={deadLetterError}
                      {...(clearedName !== undefined && chosen === undefined
                        ? {
                            constraintText: `${clearedName} was cleared: a dead-letter queue is of the queue's own type.`,
                          }
                        : {})}
                    >
                      <ChoiceSelect<QueueItem>
                        source={queueChoices(engineOrigin, { kind: form.kind, redriveAllow: true })}
                        connection={connection}
                        things="queues"
                        placeholder="Choose a queue"
                        none={noQueuesText(form.kind)}
                        selectRef={deadLetterRef}
                        invalid={deadLetterError !== undefined}
                        value={chosen}
                        onChange={(deadLetter) => {
                          change({ deadLetter });
                        }}
                      />
                    </FormField>
                    <FormField
                      label="Maximum receives"
                      constraintText={MAX_RECEIVES_RULE}
                      errorText={messages.maxReceives}
                    >
                      <Input
                        ref={maxReceivesRef}
                        inputMode="numeric"
                        value={form.maxReceives}
                        invalid={messages.maxReceives !== undefined}
                        onChange={({ detail }) => {
                          change({ maxReceives: detail.value });
                        }}
                      />
                    </FormField>
                  </SpaceBetween>
                )}
              </SpaceBetween>
            </Container>

            <TagsField
              ref={tagsRef}
              rows={form.tags}
              onChange={(tags) => {
                change({ tags });
              }}
              errors={tried ? tagCheck.errors : undefined}
              valueErrors={tried ? tagCheck.valueErrors : undefined}
              maxRows={MAX_TAGS}
              maxRowsReason={MAX_TAGS_REASON}
            />

            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {/* Mounted only while it asks, so nothing of it is in the page before "Cancel" is pressed. */}
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
