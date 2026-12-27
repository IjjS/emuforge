import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { ChoiceSelect } from '../../../components/choice-select';
import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { noQueuesText, queueChoices, type QueueItem } from '../../../components/queue-topic-choices';
import { queuePath } from '../../../components/resource-paths';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { OPERATIONS, type Subscription, type SubscriptionSetting, type SubscriptionSettingsAttributes } from '../api';
import {
  DEAD_LETTER_LABEL,
  deadLetterArnOf,
  deadLetterDescription,
  endpointName,
  NO_DEAD_LETTER,
  NO_DEAD_LETTER_ON_SETTINGS,
  RAW_ON_LAMBDA_REASON,
  RAW_SENTENCES,
  redrivePolicyOf,
  SCOPE_SENTENCES,
} from '../format';
import { usePageSignal, useSavedQueue, useSubscriptionSettings, useTopicType } from '../queries';
import { useStartedChoice } from './started-choice';

const SCOPE_OPTIONS = [
  { value: 'MessageAttributes', label: 'Message attributes', description: SCOPE_SENTENCES.MessageAttributes },
  { value: 'MessageBody', label: 'Message body', description: SCOPE_SENTENCES.MessageBody },
] as const;

const LOADING_SETTINGS = 'Loading subscription settings';
const SETTINGS_LOADED = 'Subscription settings loaded';

const SAVED_QUEUE_LABEL = 'Saved dead-letter queue ARN';

const RAW_OPTIONS = [
  { value: 'true', label: 'On', description: RAW_SENTENCES.true },
  { value: 'false', label: 'Off', description: RAW_SENTENCES.false },
] as const;

export interface FilterPolicyRecovery {
  signal: AbortSignal;
  showError: (detail: ReactNode) => void;
  focus: () => void;
}

interface SubscriptionSettingsProps {
  subscription: Subscription;
  /** The subscription's topic, whose type narrows the dead-letter queues. */
  topicArn: string;
  /** That type as the topic's page shows it: used once `GetTopicAttributes` answered 501, when it cannot be read here. */
  topicFifo: boolean;
  connection: AreaConnection;
  /** Counts the presses that open the panel: each one focuses its heading, also while the panel is open. */
  openings: number;
  pending: { arn: string; setting: SubscriptionSetting } | undefined;
  saveUnavailable: boolean;
  onSave: (arn: string, setting: SubscriptionSetting, recovery?: FilterPolicyRecovery) => Promise<boolean>;
  onClose: () => void;
}

interface SettingsFieldsProps {
  settings: SubscriptionSettingsAttributes;
  subscription: Subscription;
  connection: AreaConnection;
  /** Whether the subscription's topic is FIFO; `undefined` while its type is not read. */
  topicFifo: boolean | undefined;
  /** Why the topic's type could not be read. */
  topicFailure: string | undefined;
  arn: string;
  /** How the settings shown stand: the last answer, being read again, or left from before a failed read. */
  reading: SettingsReading;
  /** Nothing can be saved: the settings are being read or could not be, or `locked`. */
  disabled: boolean;
  /** The filter policy cannot be typed or copied either: a save in flight, or an operation the emulator lacks. */
  locked: boolean;
  saving: SubscriptionSetting | undefined;
  settingsClose: RefObject<ButtonProps.Ref | null>;
  panel: RefObject<HTMLElement | null>;
  onSave: (setting: SubscriptionSetting, recovery?: FilterPolicyRecovery) => Promise<boolean>;
}

type SettingsReading = 'current' | 'loading' | 'failed';
type DraftName = Exclude<SubscriptionSetting['name'], 'RedrivePolicy'>;
type Drafts = Record<DraftName, string | undefined>;

/** How far around an element its focus ring is drawn, in pixels. */
const FOCUS_RING = 4;

/** Whether `element` and its focus ring are in the view, with none of the bars that stay in view over them. */
function isInClearView(element: Element, panel: Element): boolean {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return [top - FOCUS_RING, bottom + FOCUS_RING].every((y) =>
    [left, (left + right) / 2, right].every((x) => panel.contains(document.elementFromPoint?.(x, y) ?? null)),
  );
}

/** Scrolls the page to `element` only when it is out of view or under a sticky bar. */
function bringIntoClearView(element: Element, panel: Element) {
  if (!isInClearView(element, panel)) {
    element.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }
}

/**
 * Focuses the panel's "Refresh" for the user, who may be far below it, and brings it into clear view: the browser's own
 * scroll on focus does not see a sticky bar.
 */
function focusInClearView(button: ButtonProps.Ref | null, panel: Element | null) {
  button?.focus({ preventScroll: true });
  const focused = document.activeElement;
  if (panel !== null && focused !== null && panel.contains(focused)) {
    bringIntoClearView(focused, panel);
  }
}

/**
 * Keeps keyboard focus in the panel while its settings are read again: when the read removes or disables the element
 * that holds it, `focusFallback` is called. Focus outside the panel, or that the user took away from it, is left alone.
 * `unsettled`: a read is in flight or failed, as one that fails at once is never seen in flight.
 */
function useFocusThroughReads(unsettled: boolean, saving: boolean, focusFallback: () => void) {
  const held = useRef<Element | null>(null);
  const reading = useRef(false);
  // After every commit, as what a read changes may come in the commits after it, up to the end of the save it follows.
  useLayoutEffect(() => {
    reading.current ||= unsettled;
    const element = held.current;
    const active = document.activeElement;
    if (
      reading.current &&
      element !== null &&
      (!element.isConnected || element.matches(':disabled')) &&
      // A browser drops the focus of a disabled element only later.
      (active === null || active === document.body || active === element)
    ) {
      focusFallback();
    }
    reading.current &&= unsettled || saving;
  });
  return {
    onFocus: ({ currentTarget, target }: FocusEvent<HTMLElement>) => {
      // The events of a dialog's portal arrive here too.
      held.current = currentTarget.contains(target) ? target : null;
    },
    onBlur: ({ target }: FocusEvent<HTMLElement>) => {
      // The element stays active when only the window loses focus. React reports no blur of an element it removes.
      if (document.activeElement !== target) {
        held.current = null;
      }
    },
  };
}

/** The queue a subscription's `RedrivePolicy` names, as a choice, before the list says more of it. */
function startedQueue(arn: string): QueueItem {
  return { arn, name: arn, url: '', fifo: arn.endsWith('.fifo'), byQueue: false };
}

/**
 * The dead-letter queue the subscription holds, as last read (issue 546, R1), whatever the editor below has chosen: its
 * ARN always, and "View dead-letter queue" only once the emulator is seen to hold the queue of that very ARN. The queue
 * is looked up again for each answer of the settings, and there is no link while they are read or could not be.
 *
 * "Retry" looks up the queue alone, so the user stays here: the button is kept, loading, until the answer, and when the
 * answer has no "Retry" the block takes its focus. The block is brought into clear view at the press and the answer.
 */
function SavedDeadLetterQueue({
  settings,
  reading,
  connection,
  panel,
}: {
  settings: SubscriptionSettingsAttributes;
  reading: SettingsReading;
  connection: AreaConnection;
  panel: RefObject<HTMLElement | null>;
}) {
  const handleFollow = useFollow();
  // Each answer is an object of its own; numbered so an earlier answer's lookup never stands for a later one's.
  const [answer, setAnswer] = useState({ settings, number: 0 });
  if (answer.settings !== settings) {
    setAnswer({ settings, number: answer.number + 1 });
  }
  const arn = deadLetterArnOf(settings.RedrivePolicy);
  const current = reading === 'current';
  const queue = useSavedQueue(connection.engineOrigin, arn, answer.number, current);
  const failure =
    queue.failure === undefined ? undefined : readFailureState(queue.failure, connection, 'dead-letter queue');

  const block = useRef<HTMLDivElement>(null);
  const retryButton = useRef<ButtonProps.Ref>(null);
  const retryFocused = useRef(false);
  // The answer of the settings whose lookup was last retried: a first lookup has no "Retry" while it runs.
  const [retried, setRetried] = useState<number>();
  const retrying = current && queue.loading && retried === answer.number;
  const retryShown =
    retrying || (current && !queue.loading && failure !== undefined && queue.failure?.kind !== 'not-implemented');
  const reveal = () => {
    if (block.current !== null && panel.current !== null) {
      bringIntoClearView(block.current, panel.current);
    }
  };
  const wasRetrying = useRef(false);
  useLayoutEffect(() => {
    const answered = wasRetrying.current && !retrying;
    wasRetrying.current = retrying;
    if (!retryFocused.current) {
      return;
    }
    if (retryShown) {
      if (answered) {
        reveal();
      }
      return;
    }
    retryFocused.current = false;
    const active = document.activeElement;
    // While the settings are read, the panel's own "Refresh" takes the focus instead.
    if (current && (active === null || active === document.body)) {
      block.current?.focus({ preventScroll: true });
      reveal();
    }
  });
  const handleRetry = () => {
    // Not every browser focuses a button that is clicked.
    retryButton.current?.focus({ preventScroll: true });
    reveal();
    setRetried(answer.number);
    queue.refresh();
  };

  let finding: ReactNode;
  if (reading === 'loading' && arn !== undefined) {
    finding = <StatusIndicator type="loading">Reading the saved queue again</StatusIndicator>;
  } else if (reading === 'failed') {
    finding = (
      <StatusIndicator type="warning">
        <ValueText kind="text" value="From an earlier read. The subscription settings could not be read again." />
      </StatusIndicator>
    );
  } else if (arn === undefined) {
    finding =
      settings.RedrivePolicy === undefined || settings.RedrivePolicy === '' ? undefined : (
        <StatusIndicator type="info">
          This redrive policy names no dead-letter queue that Studio can read.
        </StatusIndicator>
      );
  } else if (queue.loading) {
    finding = <StatusIndicator type="loading">Looking up the queue</StatusIndicator>;
  } else if (failure !== undefined) {
    finding = (
      <SpaceBetween size="xxs">
        <StatusIndicator type={failure.type}>{failure.first}</StatusIndicator>
        {failure.detail !== undefined && <Box>{failure.detail}</Box>}
        {failure.recovery && (
          <Link href="/" onFollow={handleFollow}>
            Connection status
          </Link>
        )}
      </SpaceBetween>
    );
  } else if (queue.value === true) {
    finding = (
      <Link href={queuePath(endpointName(arn))} onFollow={handleFollow}>
        View dead-letter queue
      </Link>
    );
  } else {
    finding = (
      <StatusIndicator type="warning">
        <ValueText kind="text" value="The emulator holds no queue with this ARN." />
      </StatusIndicator>
    );
  }

  return (
    <div
      ref={block}
      data-testid="subscription-saved-dead-letter-queue"
      role="group"
      aria-label="Saved dead-letter queue"
      tabIndex={-1}
    >
      <KeyValuePairs
        items={[
          {
            label: SAVED_QUEUE_LABEL,
            value: (
              <SpaceBetween size="xxs">
                {arn === undefined ? (
                  <ValueText kind="text" value={settings.RedrivePolicy} none={NO_DEAD_LETTER} />
                ) : (
                  <CopyValue label={SAVED_QUEUE_LABEL} value={arn} kind="address" />
                )}
                {finding !== undefined && <div role="status">{finding}</div>}
                {retryShown && (
                  <div
                    onFocus={() => {
                      retryFocused.current = true;
                    }}
                    onBlur={({ target }) => {
                      // The button stays active when only the window loses focus.
                      retryFocused.current = document.activeElement === target;
                    }}
                  >
                    <Button ref={retryButton} loading={retrying} onClick={handleRetry}>
                      Retry
                    </Button>
                  </div>
                )}
              </SpaceBetween>
            ),
          },
        ]}
      />
    </div>
  );
}

interface DeadLetterEditorProps {
  start: string | undefined;
  connection: AreaConnection;
  subscription: Subscription;
  topicFifo: boolean | undefined;
  topicFailure: string | undefined;
  disabled: boolean;
  saving: boolean;
  onSave: (setting: SubscriptionSetting) => Promise<boolean>;
  onSaved: (arn: string | undefined) => void;
}

function DeadLetterEditor({
  start,
  connection,
  subscription,
  topicFifo,
  topicFailure,
  disabled,
  saving,
  onSave,
  onSaved,
}: DeadLetterEditorProps) {
  const [failed, setFailed] = useState(false);
  // An SQS subscription takes a dead-letter queue of its own queue's kind, any other one of the topic's. The list leaves
  // out the subscription's own queue, and nothing is read before the topic's kind is known.
  const sqsEndpoint = subscription.protocol === 'sqs';
  const fifo = sqsEndpoint ? subscription.endpoint.endsWith('.fifo') : topicFifo === true;
  const kind = fifo ? 'fifo' : 'standard';
  const choice = useStartedChoice<QueueItem>(
    queueChoices(topicFifo === undefined ? undefined : connection.engineOrigin, {
      kind,
      without: sqsEndpoint ? [subscription.endpoint] : [],
    }),
    start === undefined ? undefined : startedQueue(start),
    (listed, started) => listed.arn === started.arn,
  );
  const handleSave = async () => {
    setFailed(false);
    const arn = choice.made?.arn;
    const saved = await onSave({ name: 'RedrivePolicy', value: arn === undefined ? '' : redrivePolicyOf(arn) });
    if (saved) {
      onSaved(arn);
    } else {
      setFailed(true);
    }
  };
  return (
    <SpaceBetween size="xs">
      <FormField
        data-testid="subscription-dead-letter-queue"
        label={DEAD_LETTER_LABEL}
        description={topicFifo === undefined ? undefined : deadLetterDescription(fifo, sqsEndpoint)}
        {...(topicFailure === undefined ? {} : { errorText: topicFailure })}
      >
        <ChoiceSelect<QueueItem>
          source={choice.source}
          connection={connection}
          things="queues"
          none={noQueuesText(kind)}
          fixed={NO_DEAD_LETTER}
          fixedDescription={NO_DEAD_LETTER_ON_SETTINGS}
          triggerVariant="option"
          value={choice.value}
          onChange={(queue) => {
            setFailed(false);
            choice.choose(queue);
          }}
        />
      </FormField>
      <div role="status" aria-atomic="true">
        {failed && (
          <StatusIndicator type="error">
            The dead-letter queue was not saved. The notification above says why; the choice is kept.
          </StatusIndicator>
        )}
      </div>
      <Button
        data-testid="subscription-settings-save-dead-letter"
        disabled={!saving && (disabled || !choice.changed)}
        loading={saving}
        onClick={() => {
          void handleSave();
        }}
      >
        Save dead-letter queue
      </Button>
    </SpaceBetween>
  );
}

/**
 * "Dead-letter queue": a setting of its own, started on the subscription's `RedrivePolicy`. After a saved change it
 * starts on the saved value until the subscription's own answer differs from the one it was saved over, so a second
 * press sends nothing and the field shows the saved queue whichever of the two reads answers first.
 */
function DeadLetterSetting(props: Omit<DeadLetterEditorProps, 'start' | 'onSaved'> & { reported: string | undefined }) {
  const [saved, setSaved] = useState<{ over: string | undefined; value: string | undefined }>();
  const { reported, ...rest } = props;
  const start = saved !== undefined && saved.over === reported ? saved.value : reported;
  return (
    <DeadLetterEditor
      key={start ?? ''}
      {...rest}
      start={start}
      onSaved={(value) => {
        setSaved({ over: reported, value });
      }}
    />
  );
}

function SettingsFields({
  settings,
  subscription,
  connection,
  topicFifo,
  topicFailure,
  arn,
  reading,
  disabled,
  locked,
  saving,
  settingsClose,
  panel,
  onSave,
}: SettingsFieldsProps) {
  const policyInput = useRef<TextareaProps.Ref>(null);
  const clearOpener = useRef<ButtonProps.Ref>(null);
  const wasClearOpen = useRef(false);
  const editorSignal = usePageSignal();
  const [policyError, setPolicyError] = useState<ReactNode>();
  const [clearFailed, setClearFailed] = useState(false);
  const [read, setRead] = useState(settings);
  const [drafts, setDrafts] = useState<Drafts>({
    FilterPolicy: undefined,
    FilterPolicyScope: undefined,
    RawMessageDelivery: undefined,
  });
  const [clearDialog, setClearDialog] = useState<'closed' | 'open' | 'cleared'>('closed');
  const [submitted, setSubmitted] = useState<{
    name: DraftName;
    before: SubscriptionSettingsAttributes;
  }>();
  const savedPolicy = settings.FilterPolicy ?? '';
  const hasPolicy = settings.FilterPolicy !== undefined;
  const clearOpen = clearDialog === 'open';
  const clearing = saving?.name === 'FilterPolicy' && saving.value === '';
  const clearDisabled = disabled || !hasPolicy;
  useLayoutEffect(() => {
    if (wasClearOpen.current && !clearOpen) {
      // A successful clear invalidates its opener, even if readback is still settling.
      const target = clearDialog === 'cleared' || clearDisabled ? settingsClose : clearOpener;
      target.current?.focus();
    }
    wasClearOpen.current = clearOpen;
  }, [clearOpen, clearDialog, clearDisabled, settingsClose]);

  const currentScope = hasPolicy ? settings.FilterPolicyScope : undefined;
  const savedName = submitted !== undefined && submitted.before !== settings ? submitted.name : undefined;
  if (settings !== read || savedName !== undefined) {
    setRead(settings);
    setDrafts({
      FilterPolicy:
        savedName === 'FilterPolicy' || drafts.FilterPolicy === savedPolicy ? undefined : drafts.FilterPolicy,
      FilterPolicyScope:
        !hasPolicy || savedName === 'FilterPolicyScope' || drafts.FilterPolicyScope === currentScope
          ? undefined
          : drafts.FilterPolicyScope,
      RawMessageDelivery:
        savedName === 'RawMessageDelivery' || drafts.RawMessageDelivery === settings.RawMessageDelivery
          ? undefined
          : drafts.RawMessageDelivery,
    });
    if (savedName !== undefined) {
      setSubmitted(undefined);
    }
    if (clearOpen && !clearing) {
      setClearDialog('closed');
    }
  }
  const policy = drafts.FilterPolicy ?? savedPolicy;
  const scope = SCOPE_OPTIONS.find(
    ({ value }) => value === (hasPolicy ? (drafts.FilterPolicyScope ?? currentScope) : undefined),
  );
  const raw = RAW_OPTIONS.find(({ value }) => value === (drafts.RawMessageDelivery ?? settings.RawMessageDelivery));
  // Cloudscape loading blocks activation while keeping the submitting button focusable.
  const savingPolicy = saving?.name === 'FilterPolicy' && saving.value !== '';
  const savingScope = saving?.name === 'FilterPolicyScope';
  const savingRawDelivery = saving?.name === 'RawMessageDelivery';
  // A Lambda subscription does not take raw message delivery: the emulator refuses it.
  const rawUnavailable = subscription.protocol === 'lambda';

  const handleDraft = (name: DraftName, value: string | undefined) => {
    const saved = name === 'FilterPolicy' ? savedPolicy : settings[name];
    setDrafts((current) => ({ ...current, [name]: value === saved ? undefined : value }));
  };

  const handleSave = async (setting: Exclude<SubscriptionSetting, { name: 'RedrivePolicy' }>) => {
    let recovery: FilterPolicyRecovery | undefined;
    if (setting.name === 'FilterPolicy') {
      setPolicyError(undefined);
      setClearFailed(false);
      if (setting.value !== '') {
        recovery = {
          signal: editorSignal(),
          showError: setPolicyError,
          focus: () => policyInput.current?.focus(),
        };
      }
    }
    const saved = await onSave(setting, recovery);
    if (saved) {
      setSubmitted({ name: setting.name, before: settings });
    }
    return saved;
  };

  const handleClear = async () => {
    if (clearDisabled) {
      return;
    }
    const signal = editorSignal();
    const cleared = await handleSave({ name: 'FilterPolicy', value: '' });
    if (!signal.aborted) {
      setClearFailed(!cleared);
      setClearDialog(cleared ? 'cleared' : 'closed');
    }
  };

  const handleDismissClear = () => {
    if (!clearing) {
      setClearDialog('closed');
    }
  };

  return (
    <SpaceBetween size="l">
      <SpaceBetween size="xs">
        <FormField
          data-testid="subscription-filter-policy"
          label="Filter policy"
          constraintText="Enter a JSON filter policy."
          errorText={policyError}
          description={
            !hasPolicy ? (
              'No filter policy'
            ) : policy !== settings.FilterPolicy ? (
              <>
                Current policy <ValueText kind="text" value={settings.FilterPolicy} />
              </>
            ) : undefined
          }
        >
          <Textarea
            ref={policyInput}
            value={policy}
            // Read-only while the settings are read again and after a failed read: a disabled field would lose the focus
            // of who types in it, and its draft could not be copied by keyboard.
            readOnly={reading !== 'current'}
            disabled={locked}
            onChange={({ detail }) => {
              setPolicyError(undefined);
              handleDraft('FilterPolicy', detail.value);
            }}
          />
        </FormField>
        <div>
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              data-testid="subscription-settings-save-policy"
              disabled={!savingPolicy && (disabled || policy === '' || policy === settings.FilterPolicy)}
              loading={savingPolicy}
              onClick={() => {
                void handleSave({ name: 'FilterPolicy', value: policy });
              }}
            >
              Save filter policy
            </Button>
            <Button
              ref={clearOpener}
              data-testid="subscription-settings-clear-policy"
              disabled={clearDisabled}
              onClick={() => {
                setClearDialog('open');
              }}
            >
              Clear filter policy
            </Button>
          </SpaceBetween>
          <div role="status" aria-atomic="true" data-testid="subscription-settings-clear-status">
            {clearFailed && (
              <Box margin={{ top: 'xs' }}>
                <StatusIndicator type="error">The filter policy could not be cleared.</StatusIndicator>
              </Box>
            )}
          </div>
        </div>
      </SpaceBetween>
      <SpaceBetween size="xs">
        <FormField
          data-testid="subscription-filter-policy-scope"
          label="Filter policy scope"
          constraintText={hasPolicy ? undefined : 'Save a filter policy to edit its scope.'}
        >
          <Select
            options={SCOPE_OPTIONS}
            selectedOption={scope ?? null}
            placeholder={currentScope ?? 'Not set'}
            disabled={disabled || !hasPolicy}
            onChange={({ detail }) => {
              handleDraft('FilterPolicyScope', detail.selectedOption.value);
            }}
          />
        </FormField>
        <Button
          data-testid="subscription-settings-save-scope"
          disabled={!savingScope && (disabled || scope === undefined || !hasPolicy || scope.value === currentScope)}
          loading={savingScope}
          onClick={() => {
            if (scope !== undefined) {
              void handleSave({ name: 'FilterPolicyScope', value: scope.value });
            }
          }}
        >
          Save scope
        </Button>
      </SpaceBetween>
      <SpaceBetween size="xs">
        <FormField
          data-testid="subscription-raw-message-delivery"
          label="Raw message delivery"
          {...(rawUnavailable ? { description: RAW_ON_LAMBDA_REASON } : {})}
        >
          <Select
            options={RAW_OPTIONS}
            selectedOption={raw ?? null}
            placeholder={settings.RawMessageDelivery ?? 'Not set'}
            disabled={disabled || rawUnavailable}
            onChange={({ detail }) => {
              handleDraft('RawMessageDelivery', detail.selectedOption.value);
            }}
          />
        </FormField>
        <Button
          data-testid="subscription-settings-save-raw-delivery"
          disabled={
            !savingRawDelivery &&
            (disabled || rawUnavailable || raw === undefined || raw.value === settings.RawMessageDelivery)
          }
          loading={savingRawDelivery}
          onClick={() => {
            if (raw !== undefined) {
              void handleSave({ name: 'RawMessageDelivery', value: raw.value });
            }
          }}
        >
          Save raw message delivery
        </Button>
      </SpaceBetween>
      <SavedDeadLetterQueue settings={settings} reading={reading} connection={connection} panel={panel} />
      <DeadLetterSetting
        reported={deadLetterArnOf(settings.RedrivePolicy)}
        connection={connection}
        subscription={subscription}
        topicFifo={topicFifo}
        topicFailure={topicFailure}
        disabled={disabled}
        saving={saving?.name === 'RedrivePolicy'}
        onSave={onSave}
      />
      {/* Keep the modal's autofocus target stable while the header button is disabled. */}
      <AreaModal
        visible={clearOpen}
        hideDismissButton
        header={
          <>
            <Box variant="span" float="right" margin={{ left: 's' }}>
              <Button
                ariaLabel="Close dialog"
                data-testid="subscription-settings-clear-dismiss"
                disabled={clearing}
                iconName="close"
                variant="icon"
                onClick={handleDismissClear}
              />
            </Box>
            Clear filter policy?
          </>
        }
        onDismiss={handleDismissClear}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" disabled={clearing} onClick={handleDismissClear}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!clearing && clearDisabled}
                loading={clearing}
                onClick={() => {
                  void handleClear();
                }}
              >
                Clear filter policy
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="xs">
          <Box variant="p">
            Clear the filter policy for this subscription? Its filter policy scope will also be removed.
          </Box>
          <ValueText kind="address" value={arn} />
        </SpaceBetween>
        <div role="status" aria-atomic="true" data-testid="subscription-settings-clear-progress">
          {clearing && (
            <Box margin={{ top: 'xs' }}>
              <StatusIndicator type="in-progress">Clearing filter policy</StatusIndicator>
            </Box>
          )}
        </div>
      </AreaModal>
    </SpaceBetween>
  );
}

export function SubscriptionSettings({
  subscription,
  topicArn,
  topicFifo: shownFifo,
  connection,
  openings,
  pending,
  saveUnavailable,
  onSave,
  onClose,
}: SubscriptionSettingsProps) {
  const { arn, endpoint } = subscription;
  const { value, failure, loading, refresh } = useSubscriptionSettings(connection.engineOrigin, arn);
  const topic = useTopicType(connection.engineOrigin, topicArn);
  // A topic never changes its type, so what the page shows holds; its own alert names the refusal.
  const typeRefused = topic.failure?.kind === 'not-implemented';
  const readFifo = topic.value?.found === true ? topic.value.topic.fifo : undefined;
  const topicFifo = typeRefused ? (readFifo ?? shownFifo) : readFifo;
  let topicFailure: string | undefined;
  if (topic.failure !== undefined && !typeRefused) {
    topicFailure = `The topic's type could not be read: ${readFailureState(topic.failure, connection, 'topic').firstText}`;
  } else if (topic.value?.found === false && !typeRefused) {
    topicFailure = 'The topic is not in the emulator, so its type is not known and no queue is offered.';
  }
  const failureState =
    failure === undefined ? undefined : readFailureState(failure, connection, 'subscription settings');
  const readUnavailable = failure?.kind === 'not-implemented';
  const panel = useRef<HTMLDivElement>(null);
  const headingText = useRef<HTMLSpanElement>(null);
  const settingsClose = useRef<ButtonProps.Ref>(null);
  const settingsRefresh = useRef<ButtonProps.Ref>(null);
  useLayoutEffect(() => {
    const heading = headingText.current?.closest('h2');
    if (heading !== undefined && heading !== null) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView?.({ block: 'center' });
    }
  }, [openings]);
  const focusRefresh = () => {
    focusInClearView(settingsRefresh.current, panel.current);
  };
  const locked = readUnavailable || pending !== undefined || saveUnavailable;
  const disabled = loading || failure !== undefined || locked;
  const focusHandlers = useFocusThroughReads(loading || failure !== undefined, pending !== undefined, focusRefresh);
  const handleRetry = () => {
    // "Retry" goes with the failure while the settings are read, and would take the focus with it.
    focusRefresh();
    refresh();
  };
  // The panel's own read, said apart from the topic's. In an effect, so the region is there before its first words.
  const [announcement, announce] = useAnnouncer();
  const readStatus = loading ? LOADING_SETTINGS : (failureState?.firstText ?? SETTINGS_LOADED);
  useEffect(() => {
    announce(readStatus);
  }, [announce, readStatus]);

  return (
    <div ref={panel} {...focusHandlers}>
      <Container
        data-testid="subscription-settings"
        header={
          <Header
            variant="h2"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                {/* Loading, and disabled with a reason, both block activation and keep the button's focus. */}
                <Button
                  ref={settingsRefresh}
                  onClick={refresh}
                  loading={loading}
                  disabled={readUnavailable}
                  disabledReason={`Not implemented by the emulator: ${OPERATIONS.getSubscriptionAttributes}.`}
                >
                  Refresh
                </Button>
                <Button ref={settingsClose} onClick={onClose}>
                  Close
                </Button>
              </SpaceBetween>
            }
          >
            <span ref={headingText}>Subscription settings</span>
          </Header>
        }
      >
        <SpaceBetween size="l">
          <KeyValuePairs
            columns={2}
            minColumnWidth={260}
            items={[
              { label: 'Subscription ARN', value: <CopyValue label="Subscription ARN" value={arn} kind="address" /> },
              { label: 'Endpoint', value: <CopyValue label="Endpoint" value={endpoint} kind="address" /> },
            ]}
          />
          {(loading || failureState !== undefined) && (
            <div data-testid="subscription-settings-read-status">
              {loading && <StatusIndicator type="loading">{LOADING_SETTINGS}</StatusIndicator>}
              {!loading &&
                failureState !== undefined &&
                (readUnavailable ? (
                  <SpaceBetween size="xxs">
                    <StatusIndicator type={failureState.type}>{failureState.first}</StatusIndicator>
                    <Box variant="p">{failureState.detail}</Box>
                  </SpaceBetween>
                ) : (
                  <ReadFailure state={failureState} onRetry={handleRetry} />
                ))}
            </div>
          )}
          {value !== undefined && (
            <SettingsFields
              settings={value}
              subscription={subscription}
              connection={connection}
              topicFifo={topicFifo}
              topicFailure={topicFailure}
              arn={arn}
              reading={loading ? 'loading' : failure === undefined ? 'current' : 'failed'}
              disabled={disabled}
              locked={locked}
              saving={pending?.arn === arn ? pending.setting : undefined}
              settingsClose={settingsClose}
              panel={panel}
              onSave={(setting, recovery) => (disabled ? Promise.resolve(false) : onSave(arn, setting, recovery))}
            />
          )}
        </SpaceBetween>
        {announcement}
      </Container>
    </div>
  );
}
