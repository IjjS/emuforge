import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import RadioGroup from '@cloudscape-design/components/radio-group';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import { CopyValue } from '../../../components/copy-value';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../components/lambda-function-choices';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import {
  standardQueueChoices,
  standardTopicChoices,
  type QueueChoice,
  type TopicChoice,
} from '../../../components/queue-topic-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { CREATE_FUNCTION_PATH, CREATE_QUEUE_PATH, CREATE_TOPIC_PATH } from '../../../components/resource-paths';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { NO_SUCH_BUCKET, type NotificationConfiguration, type NoSuchBucket } from '../api';
import { connectionStatus, pageFailure } from '../components/bucket-read';
import { BucketNotFound, BucketReadFailure } from '../components/bucket-read-state';
import { NotificationChangeStatus } from '../components/notification-change-status';
import { NotificationLoadUnavailable } from '../components/notification-read-state';
import { eventChoices, eventTypeOf, withoutCovered } from '../event-types';
import { bucketPropertiesPath, eventNotificationId } from '../format';
import {
  editableNotification,
  notificationDraft,
  notificationIdCounts,
  notificationRules,
  type DestinationType,
  type EditableNotification,
  type NotificationDraft,
  type NotificationChange,
} from '../notifications';
import { useBucketProperty } from '../queries';
import { useNotificationChange, type NotificationChangeControl } from '../use-notification-change';

export const CREATE_TITLE = 'Create event notification';
export const EDIT_TITLE = 'Edit event notification';

const DESTINATIONS: { value: DestinationType; label: string; description: string }[] = [
  { value: 'SQS queue', label: 'SQS queue', description: 'The events go to a standard SQS queue.' },
  { value: 'SNS topic', label: 'SNS topic', description: 'The rule names a standard SNS topic.' },
  { value: 'Lambda function', label: 'Lambda function', description: 'The rule names a Lambda function.' },
];

/** What each destination type is called in the field's words. */
const THINGS: Record<DestinationType, { one: string; many: string; none: string }> = {
  'SQS queue': { one: 'queue', many: 'queues', none: 'No standard queues in the emulator' },
  'SNS topic': { one: 'topic', many: 'topics', none: 'No standard topics in the emulator' },
  'Lambda function': { one: 'function', many: 'functions', none: 'No functions in the emulator' },
};

/** Where each destination type is created in Studio, and what the link says. */
const CREATING: Record<DestinationType, { href: string; text: string }> = {
  'SQS queue': { href: CREATE_QUEUE_PATH, text: 'Create a queue' },
  'SNS topic': { href: CREATE_TOPIC_PATH, text: 'Create a topic' },
  'Lambda function': { href: CREATE_FUNCTION_PATH, text: 'Create a function' },
};

/** What the destination field says beside its choices; a FIFO queue or topic is left out of the first two. */
const POLICY = 'Its policy must let S3 send events to it.';
const STANDARD_ONLY =
  'Only standard queues and topics are offered, because the emulator refuses a FIFO queue or topic as a destination.';

/** Why the destination and the event types cannot be changed while the rule cannot be saved. */
export const SAVING = 'The notification is being saved.';
export const UNAVAILABLE = 'The notification cannot be changed now.';

export const DUPLICATE_NAME = 'Another notification of this bucket has this name.';

type NotificationSave = Exclude<NotificationChange, { kind: 'delete' }>;

export function NotificationPage({ connection, params }: ScreenPageProps) {
  const bucket = params.name ?? '';
  const editing = params.id !== undefined;
  const properties = bucketPropertiesPath(bucket);
  const navigate = useNavigate();
  const follow = useFollow();
  const flash = usePageFlash();
  useShowsResources('buckets');
  const [generation, setGeneration] = useState(0);
  const [loadRetryGeneration, setLoadRetryGeneration] = useState<number>();
  const [submitted, setSubmitted] = useState<{ generation: number; save: NotificationSave }>();
  const read = useBucketProperty(connection.engineOrigin, bucket, 'notifications', { generation, enabled: true });
  const [readback, setReadback] = useState<{
    generation: number;
    value: NotificationConfiguration | NoSuchBucket;
  }>();
  const change = useNotificationChange(
    connection.engineOrigin,
    bucket,
    connection.result !== undefined && connection.result.kind !== 'connected',
    () => flash.handOver(properties, [{ type: 'success', content: 'Event notification saved' }]),
    (value) => setReadback({ generation, value }),
  );

  const status = connectionStatus(connection);
  const disconnected = status !== undefined;
  const [wasDisconnected, setWasDisconnected] = useState(false);
  if (wasDisconnected !== disconnected) {
    setWasDisconnected(disconnected);
    if (!disconnected) {
      setGeneration((current) => current + 1);
    }
  }

  const changeKind = change.state.kind;
  const feedbackRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<ButtonProps.Ref>(null);
  useEffect(() => {
    if (changeKind !== 'idle' && changeKind !== 'unconfirmed') {
      feedbackRef.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [changeKind]);

  const showSubmitted =
    submitted !== undefined &&
    (changeKind === 'unconfirmed' ||
      (change.state.kind === 'pending' && (change.state.checkingAgain || submitted.generation !== generation)));

  function handleSave(save: NotificationSave) {
    setSubmitted({ generation, save });
    change.submit(save);
  }

  const id = eventNotificationId(params.id);
  // A verification read belongs to the editor's read generation at the time it began.
  // A reconnect opens a fresh generation so a delayed answer cannot replace its result.
  const currentReadback = readback?.generation === generation ? readback : undefined;
  const configuration = currentReadback?.value ?? read.value;
  const rules = configuration === undefined || configuration === NO_SUCH_BUCKET ? [] : notificationRules(configuration);
  const counts = notificationIdCounts(rules);
  const target = rules.find((rule) => rule.data.Id === id && editableNotification(rule, counts));
  const eligible = target !== undefined && editableNotification(target, counts) ? target : undefined;
  const editProblem =
    id === undefined
      ? 'The notification address is invalid.'
      : counts.get(id) === undefined
        ? 'The notification was not found.'
        : counts.get(id) !== 1
          ? 'More than one notification has this name.'
          : 'The notification was not found.';
  const unsupportedRead = read.failure?.kind === 'not-implemented';

  const returnLink = (
    <Link href={properties} onFollow={follow}>
      Return to Properties
    </Link>
  );

  function handleLoadRetry() {
    setLoadRetryGeneration(generation);
    read.again();
  }

  function handleRefresh() {
    change.clear();
    setGeneration((current) => current + 1);
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={
          <>
            Bucket <ValueText kind="name" value={bucket} />
          </>
        }
      >
        {editing ? EDIT_TITLE : CREATE_TITLE}
      </Header>
      {changeKind !== 'idle' && (
        <div
          ref={feedbackRef}
          {...(changeKind === 'pending' ? { role: 'status', 'aria-label': 'Notification save progress' } : {})}
        >
          <NotificationChangeStatus
            change={change}
            connection={connection}
            action="Saving"
            showObserved={!disconnected && currentReadback !== undefined}
            {...(submitted === undefined ? {} : { destination: submitted.save.draft.type })}
            nextWrite={{
              label: editing ? 'Go to Save changes' : 'Go to Create event notification',
              onClick: () => submitRef.current?.focus(),
            }}
            onRefresh={handleRefresh}
          />
        </div>
      )}
      {changeKind === 'interrupted' && submitted !== undefined && (
        <NotificationReference save={submitted.save} interrupted />
      )}
      {editing && id === undefined ? (
        <Container>
          <SpaceBetween size="s">
            <Box>{editProblem}</Box>
            {returnLink}
          </SpaceBetween>
        </Container>
      ) : disconnected && !unsupportedRead ? (
        <BucketReadFailure view={{ type: status.type, first: status, recovery: true }} onRetry={handleLoadRetry} />
      ) : currentReadback === undefined && read.failure !== undefined ? (
        <SpaceBetween size="s">
          {unsupportedRead ? (
            <NotificationLoadUnavailable focus={loadRetryGeneration === generation} />
          ) : (
            <BucketReadFailure
              view={pageFailure(read.failure, connection, 'The event notifications could not be read')}
              onRetry={handleLoadRetry}
            />
          )}
          {unsupportedRead && (
            <SpaceBetween size="xs" direction="horizontal">
              <Button onClick={() => void navigate(properties)}>Cancel</Button>
              <Button variant="primary" disabled>
                {editing ? 'Save changes' : CREATE_TITLE}
              </Button>
            </SpaceBetween>
          )}
        </SpaceBetween>
      ) : configuration === NO_SUCH_BUCKET ? (
        <SpaceBetween size="s">
          <BucketNotFound name={bucket} />
          {editing && returnLink}
        </SpaceBetween>
      ) : configuration === undefined ? (
        <Container>
          <StatusIndicator type="loading">Loading event notifications</StatusIndicator>
        </Container>
      ) : editing && eligible === undefined ? (
        <Container>
          <SpaceBetween size="s">
            <Box>{editProblem}</Box>
            {returnLink}
          </SpaceBetween>
        </Container>
      ) : showSubmitted ? (
        <NotificationReference save={submitted.save} exit={returnLink} />
      ) : (
        <NotificationForm
          key={generation}
          configuration={configuration}
          target={eligible}
          change={change}
          connection={connection}
          onLeave={() => void navigate(properties)}
          onSave={handleSave}
          submitRef={submitRef}
        />
      )}
    </SpaceBetween>
  );
}

function NotificationReference({
  save,
  exit,
  interrupted = false,
}: {
  save: NotificationSave;
  exit?: ReactNode;
  interrupted?: boolean;
}) {
  const { draft } = save;
  const events = draft.events.join(', ');
  const fields = [
    { label: 'Notification name', value: draft.id, kind: 'name' },
    { label: 'Destination type', value: draft.type, kind: 'fixed' },
    { label: 'Destination ARN', value: draft.arn, kind: 'address' },
    { label: 'Event types', value: events, kind: 'fixed' },
    { label: 'Prefix', value: draft.prefix, kind: 'text' },
    { label: 'Suffix', value: draft.suffix, kind: 'text' },
  ] as const;
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            interrupted ? (
              <CopyToClipboard
                variant="button"
                textToCopy={fields.map(({ label, value }) => `${label}: ${value ?? ''}`).join('\n')}
                copyButtonText="Copy attempt"
                copySuccessText="Unsubmitted attempt copied"
                copyErrorText="Could not copy the unsubmitted attempt"
                popoverRenderWithPortal={false}
              />
            ) : (
              exit
            )
          }
        >
          {interrupted ? 'Unsubmitted attempt' : 'Submitted notification'}
        </Header>
      }
    >
      <KeyValuePairs
        columns={2}
        minColumnWidth={240}
        items={fields.map(({ label, kind, value }) => ({
          label,
          value:
            kind === 'address' ? (
              <CopyValue
                label={interrupted ? 'unsubmitted destination ARN' : 'submitted destination ARN'}
                value={value}
              />
            ) : (
              <ValueText kind={kind} value={value} none="—" />
            ),
        }))}
      />
    </Container>
  );
}

/** A destination as a choice field offers it, whichever type it is of. */
type DestinationChoice = QueueChoice | TopicChoice | LambdaFunctionChoice;

/** The last part of an ARN: a queue's or topic's name, a function's name before any qualifier. */
function nameOfArn(type: DestinationType, arn: string): string {
  if (type === 'Lambda function') return arn.split(':function:')[1]?.split(':')[0] ?? arn;
  return arn.split(':').at(-1) ?? arn;
}

/** The source with what it lists noted, so a start that the finished list lacks is told from one not yet found. */
function noting<T extends DestinationChoice>(
  source: ChoiceSource<T>,
  note: (arns: readonly string[], first: boolean, last: boolean) => void,
  start: DestinationChoice | undefined,
  missing: boolean,
): ChoiceSource<T> {
  return {
    ...source,
    read: async (at, text, token, signal) => {
      const page = await source.read(at, text, token, signal);
      note(
        page.items.map((item) => item.arn),
        token === undefined,
        page.next === undefined,
      );
      return page;
    },
    optionOf: (choice) => {
      const option = source.optionOf(choice);
      return missing && start !== undefined && choice.arn === start.arn
        ? { ...option, description: NOT_IN_LIST }
        : option;
    },
  };
}

/** The destination field of a type: the emulator's queues, topics or functions, read again on each opening. */
function DestinationField({
  type,
  connection,
  value,
  startArn,
  error,
  selectRef,
  held,
  onChange,
}: {
  type: DestinationType;
  connection: AreaConnection;
  /** The choice made, or the rule's own destination as `{ arn, name }` before a choice is made. */
  value: DestinationChoice | undefined;
  /** The ARN of the rule's destination when this type is the rule's. */
  startArn: string | undefined;
  error: string | undefined;
  selectRef: React.Ref<SelectProps.Ref>;
  /** Why the field cannot be changed now, while the rule cannot be saved. */
  held: string | undefined;
  onChange: (choice: DestinationChoice | undefined) => void;
}) {
  const [listed, setListed] = useState<{ arns: ReadonlySet<string>; ended: boolean }>();
  const words = THINGS[type];
  const endpoint = connection.engineOrigin;
  const missing =
    value !== undefined && value.arn === startArn && listed?.ended === true && !listed.arns.has(value.arn);
  function note(arns: readonly string[], first: boolean, last: boolean) {
    setListed((current) => ({
      arns: new Set([...(first || current === undefined ? [] : current.arns), ...arns]),
      ended: last,
    }));
  }
  const field = {
    connection,
    things: words.many,
    placeholder: `Choose a ${words.one}`,
    none: words.none,
    invalid: error !== undefined,
    ariaLabel: 'Destination',
    selectRef,
    held,
    // The closed field keeps the destination's ARN (or the note that the emulator's list lacks it) under its name.
    triggerVariant: 'option' as const,
    value,
  };
  if (type === 'SQS queue') {
    return (
      <ChoiceSelect<QueueChoice>
        {...field}
        source={noting(standardQueueChoices(endpoint), note, value, missing)}
        onChange={onChange}
      />
    );
  }
  if (type === 'SNS topic') {
    return (
      <ChoiceSelect<TopicChoice>
        {...field}
        source={noting(standardTopicChoices(endpoint), note, value, missing)}
        onChange={onChange}
      />
    );
  }
  return (
    <ChoiceSelect<LambdaFunctionChoice>
      {...field}
      source={noting(lambdaFunctionChoices(endpoint), note, value, missing)}
      onChange={onChange}
    />
  );
}

function NotificationForm({
  configuration,
  target,
  change,
  connection,
  onLeave,
  onSave,
  submitRef,
}: {
  configuration: NotificationConfiguration;
  target: EditableNotification | undefined;
  change: NotificationChangeControl;
  connection: AreaConnection;
  onLeave: () => void;
  onSave: (save: NotificationSave) => void;
  submitRef: React.Ref<ButtonProps.Ref>;
}) {
  const [initial] = useState(() => notificationDraft(target));
  const [draft, setDraft] = useState(initial);
  // The destination as a choice: the rule's own, named from its ARN, until another is chosen.
  const [start] = useState<DestinationChoice | undefined>(() =>
    initial.arn === '' ? undefined : { arn: initial.arn, name: nameOfArn(initial.type, initial.arn) },
  );
  const [chosen, setChosen] = useState(start);
  const [asking, setAsking] = useState(false);
  const [invalidAttempt, setInvalidAttempt] = useState<{ field: 'name' | 'arn' | 'events' }>();
  const nameRef = useRef<InputProps.Ref>(null);
  const destinationRef = useRef<SelectProps.Ref>(null);
  const eventsRef = useRef<MultiselectProps.Ref>(null);
  useEffect(() => {
    if (invalidAttempt?.field === 'name') nameRef.current?.focus();
    if (invalidAttempt?.field === 'arn') destinationRef.current?.focus();
    if (invalidAttempt?.field === 'events') eventsRef.current?.focus();
  }, [invalidAttempt]);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  const editing = target !== undefined;
  const id = draft.id.trim();
  const duplicate = notificationRules(configuration).some((rule) => rule.data.Id === id && rule.data !== target?.data);
  const idError = id === '' ? 'Enter a notification name.' : duplicate ? DUPLICATE_NAME : undefined;
  const arnError = draft.arn === '' ? `Choose a ${THINGS[draft.type].one}.` : undefined;
  const eventsError = draft.events.length === 0 ? 'Choose at least one event type.' : undefined;
  const locked =
    change.locked || change.state.kind === 'changed' || change.state.kind === 'missing' || change.readFailed;

  const held = !locked ? undefined : change.pending ? SAVING : UNAVAILABLE;

  function set<K extends keyof NotificationDraft>(field: K, value: NotificationDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function handleType(type: DestinationType) {
    if (type === draft.type) return;
    // A change of type clears the destination; the rule's own comes back when the type returns to the rule's.
    const back = type === initial.type ? start : undefined;
    setChosen(back);
    setDraft((current) => ({ ...current, type, arn: back?.arn ?? '' }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || connectionStatus(connection) !== undefined || connection.engineOrigin === undefined) return;
    if (idError !== undefined || arnError !== undefined || eventsError !== undefined) {
      setInvalidAttempt({ field: idError !== undefined ? 'name' : arnError !== undefined ? 'arn' : 'events' });
      return;
    }
    const savedDraft = { ...draft, id };
    onSave(target === undefined ? { kind: 'create', draft: savedDraft } : { kind: 'edit', target, draft: savedDraft });
  }

  const shown = invalidAttempt !== undefined;
  return (
    <form onSubmit={handleSubmit}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              ref={cancelRef}
              formAction="none"
              variant="link"
              disabled={change.pending}
              onClick={() => {
                if (
                  Object.keys(initial).some(
                    (field) =>
                      JSON.stringify(initial[field as keyof NotificationDraft]) !==
                      JSON.stringify(draft[field as keyof NotificationDraft]),
                  )
                ) {
                  setAsking(true);
                } else {
                  onLeave();
                }
              }}
            >
              Cancel
            </Button>
            <Button
              ref={submitRef}
              variant="primary"
              formAction="submit"
              disabled={locked || connection.engineOrigin === undefined || connectionStatus(connection) !== undefined}
            >
              {editing ? 'Save changes' : CREATE_TITLE}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Notification rule</Header>}>
            <SpaceBetween size="l">
              <FormField label="Notification name" errorText={shown ? idError : undefined}>
                <Input
                  ref={nameRef}
                  value={draft.id}
                  onChange={({ detail }) => set('id', detail.value)}
                  readOnly={editing || change.locked}
                />
              </FormField>
              <FormField label="Destination type">
                <RadioGroup
                  value={draft.type}
                  items={DESTINATIONS.map((item) => ({ ...item, disabled: change.locked }))}
                  onChange={({ detail }) => {
                    const type = DESTINATIONS.find((item) => item.value === detail.value)?.value;
                    if (type !== undefined) handleType(type);
                  }}
                />
              </FormField>
              <FormField
                label="Destination"
                description={draft.type === 'Lambda function' ? POLICY : `${POLICY} ${STANDARD_ONLY}`}
                constraintText={
                  <Link
                    href={CREATING[draft.type].href}
                    external
                    target="_blank"
                    externalIconAriaLabel="Opens in a new tab"
                  >
                    {CREATING[draft.type].text}
                  </Link>
                }
                errorText={shown ? arnError : undefined}
              >
                <DestinationField
                  key={draft.type}
                  type={draft.type}
                  connection={connection}
                  value={chosen}
                  startArn={initial.type === draft.type ? initial.arn : undefined}
                  error={shown ? arnError : undefined}
                  selectRef={destinationRef}
                  held={held}
                  onChange={(choice) => {
                    setChosen(choice);
                    set('arn', choice?.arn ?? '');
                  }}
                />
              </FormField>
              <FormField label="Event types" errorText={shown ? eventsError : undefined}>
                <ChoiceMultiselect
                  source={eventChoices(connection.engineOrigin, draft.events)}
                  connection={connection}
                  things="event types"
                  placeholder="Choose event types"
                  invalid={shown && eventsError !== undefined}
                  ariaLabel="Event types"
                  multiselectRef={eventsRef}
                  {...(held === undefined ? {} : { held })}
                  value={draft.events.map(eventTypeOf)}
                  onChange={(types) => set('events', withoutCovered(types.map((type) => type.name)))}
                />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container
            header={
              <Header
                variant="h2"
                description="Leave both filters empty to match every key. Prefix incoming/ and suffix .csv match incoming/orders.csv."
              >
                Object key filters
              </Header>
            }
          >
            <SpaceBetween size="l">
              <FormField label="Prefix (optional)">
                <Input
                  value={draft.prefix}
                  onChange={({ detail }) => set('prefix', detail.value)}
                  readOnly={change.locked}
                />
              </FormField>
              <FormField label="Suffix (optional)">
                <Input
                  value={draft.suffix}
                  onChange={({ detail }) => set('suffix', detail.value)}
                  readOnly={change.locked}
                />
              </FormField>
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </Form>
      {asking && (
        <DiscardDialog
          visible
          onAnswer={(answer) => {
            setAsking(false);
            if (answer === 'discard') onLeave();
            else setKept((count) => count + 1);
          }}
        />
      )}
    </form>
  );
}
