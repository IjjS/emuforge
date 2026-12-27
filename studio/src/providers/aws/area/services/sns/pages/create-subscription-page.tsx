import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Tiles from '@cloudscape-design/components/tiles';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../components/choice-select';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { noQueuesText, queueChoices, type QueueItem } from '../../../components/queue-topic-choices';
import {
  actionFailureItem,
  CodeAndMessage,
  ReadFailure,
  readFailureState,
  useAnnouncer,
} from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { OPERATIONS, type AllowOutcome, type DeliveryProtocol, type SubscriptionProtocol } from '../api';
import { EndpointSelect } from '../components/endpoint-select';
import type { EndpointFieldRef } from '../components/protocol-fields';
import { deliveryProtocolOf } from '../components/subscription-endpoint';
import { carriedTo, checkEndpoint, type EndpointChoice } from '../endpoint-choices';
import {
  DEAD_LETTER_LABEL,
  deadLetterDescription,
  LAMBDA_ON_FIFO_REASON,
  NO_DEAD_LETTER,
  NO_DEAD_LETTER_ON_CREATE,
  notImplementedReason,
  SQS_ONLY_ON_FIFO,
  topicHref,
  topicName,
  TOPICS_PATH,
} from '../format';
import { failureOf, useAllowDelivery, usePageSignal, useSubscribe, useTopic } from '../queries';

// S4, "Create subscription" (issue 536, design tasks 2 and 6; issue 546, R2): an endpoint of the protocol chosen, picked
// among what the emulator holds or typed when it holds no such list, subscribed to the topic of the page's address;
// then, for a queue or a function while "Allow this topic to deliver to it" is on, the statement or the permission that
// lets the topic deliver is added unless the policy already has one or Studio cannot tell. Each step is sent only once
// the one before succeeded. A refused `Subscribe` stays on the form; once it succeeded the topic's page opens with the
// result, which says so when the policy was not changed.

/** The page's title, its `h1` and its last crumb. */
export const CREATE_SUBSCRIPTION_TITLE = 'Create subscription';

const SUBSCRIBING = 'Subscribing';

/** The protocol tiles; on a FIFO topic only Amazon SQS can be chosen, and the Lambda tile says why. */
function protocolItems(fifo: boolean): { value: SubscriptionProtocol; label: string; description: string }[] {
  const items: { value: SubscriptionProtocol; label: string; description: string }[] = [
    { value: 'sqs', label: 'Amazon SQS', description: 'Notifications arrive in a queue as messages.' },
    {
      value: 'lambda',
      label: 'AWS Lambda',
      description: fifo ? LAMBDA_ON_FIFO_REASON : 'A function is invoked with each notification.',
    },
    { value: 'email', label: 'Email', description: 'Subscribe an email address for plain notifications.' },
    { value: 'email-json', label: 'Email-JSON', description: 'Subscribe an email address for JSON notifications.' },
    { value: 'http', label: 'HTTP', description: 'Subscribe an HTTP URL.' },
    { value: 'https', label: 'HTTPS', description: 'Subscribe an HTTPS URL.' },
    { value: 'sms', label: 'SMS', description: 'Subscribe a phone number.' },
    {
      value: 'application',
      label: 'Platform application endpoint',
      description: 'Subscribe an endpoint of a platform application.',
    },
    {
      value: 'firehose',
      label: 'Amazon Data Firehose',
      description: 'Subscribe a delivery stream with an IAM role.',
    },
  ];
  return items.map((item) => ({ ...item, disabled: fifo && item.value !== 'sqs' }));
}

const ALLOW_DESCRIPTION: Record<DeliveryProtocol, string> = {
  sqs: "Adds a statement to the queue's policy that lets this topic send messages to it. Without one the emulator delivers nothing.",
  lambda:
    'Adds a permission to the function that lets this topic invoke it. Without one the emulator delivers nothing.',
};

interface SubscribeForm {
  protocol: SubscriptionProtocol;
  endpoint: EndpointChoice | undefined;
  /** The queue for messages the subscription cannot deliver; `undefined` for "None". */
  deadLetter: QueueItem | undefined;
  /** The dead-letter queue the endpoint chosen after it cleared, being of the other kind; said until it is replaced. */
  clearedDeadLetter?: QueueItem | undefined;
  allow: boolean;
}

const START: SubscribeForm = { protocol: 'sqs', endpoint: undefined, deadLetter: undefined, allow: true };

/**
 * The form with `endpoint` chosen. A queue takes a dead-letter queue of its own kind, whatever the topic's, and never
 * itself: a dead-letter queue that is either starts again, and one of the other kind is kept aside for the field to say
 * why. Only a queue decides this; the other protocols are a standard topic's, whose queues are all standard.
 */
function withEndpoint(form: SubscribeForm, endpoint: EndpointChoice): SubscribeForm {
  if (endpoint.protocol !== 'sqs') {
    return { ...form, endpoint };
  }
  const { deadLetter, clearedDeadLetter } = form;
  if (deadLetter !== undefined && deadLetter.fifo !== endpoint.fifo) {
    return { ...form, endpoint, deadLetter: undefined, clearedDeadLetter: deadLetter };
  }
  return {
    ...form,
    endpoint,
    deadLetter: deadLetter?.arn === endpoint.arn ? undefined : deadLetter,
    // Back on a queue of its kind, what was cleared could be chosen again: the reason no longer holds.
    clearedDeadLetter: clearedDeadLetter?.fifo === endpoint.fifo ? undefined : clearedDeadLetter,
  };
}

/** Why the dead-letter field is back on "None": the queue chosen was not of the endpoint queue's kind. */
function clearedText(cleared: QueueItem): ReactNode {
  const kind = cleared.fifo ? 'standard' : 'FIFO';
  return (
    <>
      <ValueText kind="name" value={cleared.name} /> was cleared: the endpoint is a {kind} queue, so its dead-letter
      queue must be {kind} too.
    </>
  );
}

/** Whether anything differs from what the form showed when it opened (`aws-area.md`, entry 5). */
function differs(form: SubscribeForm): boolean {
  return (
    form.protocol !== START.protocol ||
    form.endpoint !== undefined ||
    form.deadLetter !== undefined ||
    form.allow !== START.allow
  );
}

/** Why the policy was not changed, when adding to it failed: the emulator's code and message, or what did not answer. */
function failureReason(failure: RequestFailure, engineOrigin: string | undefined): ReactNode {
  if (failure.kind === 'other') {
    return <CodeAndMessage code={failure.code} message={failure.message} />;
  }
  const item = actionFailureItem(failure, '', engineOrigin);
  return item.content === undefined || item.content === '' ? item.header : item.content;
}

/** "Topic not found", as the topic's page shows it, in the place of the form. */
function NotFound() {
  const handleFollow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            Topic not found
          </Box>
          <Box variant="p" color="inherit">
            The emulator holds no topic with this ARN.
          </Box>
          <Link href={TOPICS_PATH} onFollow={handleFollow}>
            View topics
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

/**
 * `/aws/sns/topics/topic/{arn}/subscribe`. The topic is read on opening ("Topic not found" when the emulator does not
 * hold it). "Create subscription" checks that an endpoint is chosen, reads a queue's ARN (`GetQueueAttributes`), sends
 * `Subscribe`, then with the choice on adds what lets the topic deliver; the topic's page opens with the result.
 */
export function CreateSubscriptionPage({ connection, params }: ScreenPageProps) {
  useShowsResources('topics');
  const arn = params['arn'] ?? '';
  const name = topicName(arn);
  const engineOrigin = connection.engineOrigin;
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const topic = useTopic(engineOrigin, arn);
  const subscribe = useSubscribe(engineOrigin);
  const allowDelivery = useAllowDelivery(engineOrigin);

  const [form, setForm] = useState<SubscribeForm>(START);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  /** The emulator answered 501 for `Subscribe`: the action stays shown, unavailable, with the failure as its reason. */
  const [unavailable, setUnavailable] = useState(false);
  const reasonId = useId();
  const busy = useRef(false);

  const endpointRef = useRef<EndpointFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  // A failure takes the focus when it is shown, so a screen reader reads it at once.
  useEffect(() => {
    if (failure !== undefined) {
      failureRef.current?.focus();
    }
  }, [failure]);

  const checked = checkEndpoint(form.protocol, form.endpoint);
  const endpointErrors = tried && !checked.ok ? checked.errors : undefined;

  /** The result on the topic's page: subscribed, and, when the policy was left, why. */
  const resultOf = (endpointName: string, left: ReactNode): FlashItem => {
    const subscribed = `Subscribed ${endpointName} to ${name}.`;
    return left === undefined
      ? { type: 'success', content: subscribed }
      : {
          type: 'warning',
          content: (
            <>
              {subscribed} Its policy was not changed: {left}
            </>
          ),
        };
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || unavailable) {
      return;
    }
    setTried(true);
    setFailure(undefined);
    const { protocol, endpoint, deadLetter, allow } = form;
    if (!checked.ok) {
      endpointRef.current?.focus();
      return;
    }
    if (engineOrigin === undefined) {
      setFailure(
        actionFailureItem(
          { kind: 'engine-did-not-answer', operation: OPERATIONS.subscribe },
          CREATE_SUBSCRIPTION_TITLE,
          undefined,
        ),
      );
      return;
    }
    busy.current = true;
    setPending(true);
    const signal = pageSignal();
    const stop = (item: FlashItem) => {
      busy.current = false;
      setPending(false);
      setFailure(item);
    };

    // The endpoint as its list gave it (a queue's ARN from `GetQueueAttributes`, a function's from `ListFunctions`), or
    // as it was typed.
    const { name: endpointName, ...subscribed } = checked.subscribed;

    try {
      await subscribe(
        {
          topicArn: arn,
          protocol,
          ...subscribed,
          ...(deadLetter === undefined ? {} : { deadLetterTargetArn: deadLetter.arn }),
        },
        signal,
      );
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      const refusal = failureOf(error, OPERATIONS.subscribe);
      setUnavailable(refusal.kind === 'not-implemented');
      stop(actionFailureItem(refusal, CREATE_SUBSCRIPTION_TITLE, engineOrigin));
      return;
    }
    if (signal.aborted) {
      return;
    }

    // Why the policy was left as it was, when it was; `undefined` when it was added, already allowed or not asked.
    let left: ReactNode;
    const deliveryProtocol = deliveryProtocolOf(protocol);
    if (allow && deliveryProtocol !== undefined) {
      try {
        const outcome: AllowOutcome = await allowDelivery(
          {
            topicArn: arn,
            protocol: deliveryProtocol,
            endpoint: subscribed.endpoint,
            ...(endpoint?.protocol === 'sqs' ? { queueUrl: endpoint.url } : {}),
          },
          signal,
        );
        if (outcome.outcome === 'not-changed') {
          left = `${outcome.reason}.`;
        }
      } catch (error) {
        left = failureReason(
          failureOf(error, protocol === 'sqs' ? OPERATIONS.setQueueAttributes : OPERATIONS.addPermission),
          engineOrigin,
        );
      }
      if (signal.aborted) {
        return;
      }
    }
    flash.handOver(topicHref(arn), [resultOf(endpointName, left)]);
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
    void navigate(topicHref(arn));
  };
  const handleDiscardAnswer = useCallback(
    (answer: DiscardAnswer) => {
      setAsking(false);
      if (answer === 'discard') {
        void navigate(topicHref(arn));
      } else {
        setKept((count) => count + 1);
      }
    },
    [navigate, arn],
  );

  const read = topic.value;
  // The topic's type, read with the form's own `GetTopicAttributes`; the choices are held until it is.
  const topicFifo = read?.found === true ? read.topic.fifo : undefined;
  // The dead-letter queue is of the endpoint queue's kind; of the topic's before a queue is chosen and for the others.
  const endpointQueue = form.endpoint?.protocol === 'sqs' ? form.endpoint : undefined;
  const deadLetterFifo = endpointQueue?.fifo ?? topicFifo === true;
  const deadLetterKind = deadLetterFifo ? 'fifo' : 'standard';
  const deliveryProtocol = deliveryProtocolOf(form.protocol);
  const topicFailure = topic.failure === undefined ? undefined : readFailureState(topic.failure, connection, 'topic');
  // A failed read of the topic is said once, as the topic's page says it; "Retry" shows the loading state between, so a
  // read that fails again is said again. Kept from the previous render, as React's own pattern for it.
  const [announcement, announce] = useAnnouncer();
  const [seenFailureLine, setSeenFailureLine] = useState<string>();
  const failureLine = topicFailure?.firstText;
  if (failureLine !== seenFailureLine) {
    setSeenFailureLine(failureLine);
    if (failureLine !== undefined) {
      announce(failureLine);
    }
  }
  let content: ReactNode;
  if (topicFailure !== undefined && topic.failure?.kind === 'not-implemented') {
    // `ReadFailure`'s layout, its "Retry" unavailable: asking again cannot succeed.
    content = (
      <Container>
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xxs">
            <StatusIndicator type={topicFailure.type}>{topicFailure.first}</StatusIndicator>
            <Box variant="p" color="inherit">
              {topicFailure.detail}
            </Box>
          </SpaceBetween>
          <Box margin={{ top: 's' }}>
            <Button disabled disabledReason={notImplementedReason(topic.failure.operation)}>
              Retry
            </Button>
          </Box>
        </Box>
      </Container>
    );
  } else if (topicFailure !== undefined) {
    content = (
      <Container>
        <ReadFailure state={topicFailure} onRetry={topic.refresh} />
      </Container>
    );
  } else if (read === undefined) {
    content = (
      <Container>
        <Box textAlign="center" color="inherit">
          <StatusIndicator type="loading">Loading topic</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (!read.found) {
    content = <NotFound />;
  } else {
    content = (
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText={SUBSCRIBING}
                disabled={unavailable}
                {...(unavailable ? { ariaDescribedby: reasonId } : {})}
              >
                {CREATE_SUBSCRIPTION_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Endpoint</Header>}>
              <SpaceBetween size="l">
                <FormField label="Protocol" description={topicFifo === true ? SQS_ONLY_ON_FIFO : undefined}>
                  <Tiles
                    value={form.protocol}
                    items={protocolItems(topicFifo === true)}
                    onChange={({ detail }) => {
                      const protocol = detail.value as SubscriptionProtocol;
                      if (protocol !== form.protocol) {
                        // A queue chosen is no function, nor the other way: the endpoint starts again.
                        setForm((current) => ({
                          ...current,
                          protocol,
                          endpoint: carriedTo(protocol, current.endpoint),
                        }));
                      }
                    }}
                  />
                </FormField>
                <EndpointSelect
                  engineOrigin={engineOrigin}
                  connection={connection}
                  protocol={form.protocol}
                  topicFifo={topicFifo}
                  value={form.endpoint}
                  errors={endpointErrors}
                  ref={endpointRef}
                  onChange={(endpoint) => {
                    setForm((current) => withEndpoint(current, endpoint));
                  }}
                />
                {deliveryProtocol !== undefined && (
                  <Checkbox
                    checked={form.allow}
                    description={ALLOW_DESCRIPTION[deliveryProtocol]}
                    onChange={({ detail }) => {
                      setForm((current) => ({ ...current, allow: detail.checked }));
                    }}
                  >
                    Allow this topic to deliver to it
                  </Checkbox>
                )}
                <FormField
                  label={DEAD_LETTER_LABEL}
                  description={
                    topicFifo === undefined
                      ? undefined
                      : deadLetterDescription(deadLetterFifo, endpointQueue !== undefined)
                  }
                  warningText={form.clearedDeadLetter === undefined ? undefined : clearedText(form.clearedDeadLetter)}
                >
                  <ChoiceSelect<QueueItem>
                    source={{
                      ...queueChoices(engineOrigin, {
                        kind: deadLetterKind,
                        without: endpointQueue === undefined ? [] : [endpointQueue.arn],
                      }),
                      ready: topicFifo !== undefined,
                    }}
                    connection={connection}
                    things="queues"
                    none={noQueuesText(deadLetterKind)}
                    fixed={NO_DEAD_LETTER}
                    fixedDescription={NO_DEAD_LETTER_ON_CREATE}
                    triggerVariant="option"
                    value={form.deadLetter}
                    onChange={(deadLetter) => {
                      setForm((current) => ({ ...current, deadLetter, clearedDeadLetter: undefined }));
                    }}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                <span id={reasonId}>{failure.content}</span>
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
    );
  }

  // The topic is named only once it is found: nothing before says that there is one to subscribe to.
  const found = topicFailure === undefined && read?.found === true;
  return (
    <>
      <SpaceBetween size="l">
        <Header variant="h1" description={found ? `Choose an endpoint for ${name}.` : undefined}>
          {CREATE_SUBSCRIPTION_TITLE}
        </Header>
        {content}
        {/* Mounted only while it asks, so nothing of it is in the page before "Cancel" is pressed. */}
        {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
      </SpaceBetween>
      {announcement}
    </>
  );
}
