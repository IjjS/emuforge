import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, readFailureState, ReadFailure } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { EntryOutcome, Published, Subscription } from '../api';
import { NONE, notImplementedReason, topicHref } from '../format';
import type { PublishMode, PublishResult } from '../publish-form';
import { deliveryTargetKey, type PublishSnapshot } from '../queries';
import { DELIVERY_MIN_WIDTH, DeliveryStatus, deliveryView } from './delivery-status';
import {
  deliveryProtocolOf,
  ENDPOINT_MIN_WIDTH,
  STATUS_MIN_WIDTH,
  SubscriptionEndpoint,
  SubscriptionStatus,
  useNarrowSubscriptions,
} from './subscription-endpoint';

// "Result" of the "Publish" tab: what the emulator answered to the last publish (issue 536, design task 3; issue 546,
// R3 and R4). A published message is followed by the subscriptions one read found after it, which says nothing of a
// delivery; a batch by each entry's own outcome.

const PUBLISHED = 'Published';
const NOT_PUBLISHED: Record<PublishMode, string> = {
  single: 'The message was not published',
  batch: 'The batch was not published',
};
const ACCEPTED = 'The emulator accepted the message.';
const DELIVERS_WHERE_ALLOWED =
  'The emulator accepted the message. A subscription receives it only if the policy of its queue or function allows this topic; Delivery on the Subscriptions tab says which do.';
const NO_SUBSCRIPTIONS = 'This topic has no subscriptions, so the message was delivered nowhere.';
const BATCH_DELIVERS_WHERE_ALLOWED =
  'The emulator accepted the published entries. A subscription receives them only if the policy of its queue or function allows this topic; Delivery on the Subscriptions tab says which do.';
/** Whose policy the sentence on delivery is about, as the Subscriptions tab heads it. */
const CHECKED_PROTOCOLS = 'Amazon SQS and AWS Lambda subscriptions';
const OTHER_PROTOCOLS = 'Other protocols';
const OTHER_PROTOCOLS_UNCHECKED = `Studio does not check their delivery and shows "${NONE}" on the Subscriptions tab.`;
const SNAPSHOT_TITLE = 'Subscriptions read after publishing';
const MORE_SUBSCRIPTIONS = 'More subscriptions are on the Subscriptions tab.';

/** A batch's totals: "{n} successful, {m} failed", and the entries the answer left out when there are any. */
function totalsOf(entries: readonly EntryOutcome[]): string {
  const count = (kind: EntryOutcome['kind']) => entries.filter((entry) => entry.kind === kind).length;
  const unreported = count('unreported');
  return `${String(count('published'))} successful, ${String(count('failed'))} failed${
    unreported === 0 ? '' : `, ${String(unreported)} without a result`
  }`;
}

/** What is announced of an outcome. */
// eslint-disable-next-line react-refresh/only-export-components -- the words shown and the words announced are one module (issue 546)
export function outcomeWords(result: PublishResult): string {
  switch (result.kind) {
    case 'published':
      return PUBLISHED;
    case 'batch':
      return totalsOf(result.entries);
    case 'refused':
      return NOT_PUBLISHED[result.mode];
  }
}

/** Where a published message went, as far as the read of the subscriptions says; no read, no claim. */
function sentenceOf(snapshot: PublishSnapshot | undefined): string {
  const page = snapshot?.page.value;
  if (page === undefined) {
    return ACCEPTED;
  }
  if (page.subscriptions.length > 0) {
    return DELIVERS_WHERE_ALLOWED;
  }
  return page.nextToken === undefined ? NO_SUBSCRIPTIONS : ACCEPTED;
}

/** A sentence on what a policy allows, under the protocols it holds for, and what is known of the others. */
function DeliveryGuidance({ children }: { children: string }) {
  return (
    <SpaceBetween size="xs">
      <div>
        <Box variant="strong" display="block">
          {CHECKED_PROTOCOLS}
        </Box>
        <Box variant="p" padding="n">
          {children}
        </Box>
      </div>
      <div>
        <Box variant="strong" display="block">
          {OTHER_PROTOCOLS}
        </Box>
        <Box variant="p" padding="n">
          {OTHER_PROTOCOLS_UNCHECKED}
        </Box>
      </div>
    </SpaceBetween>
  );
}

/** What follows an accepted message: whose policy decides, or the one sentence that holds without subscriptions. */
function AfterPublishing({ snapshot }: { snapshot: PublishSnapshot | undefined }) {
  const sentence = sentenceOf(snapshot);
  return sentence === DELIVERS_WHERE_ALLOWED ? (
    <DeliveryGuidance>{sentence}</DeliveryGuidance>
  ) : (
    <Box variant="p">{sentence}</Box>
  );
}

/** The room in pixels for a message ID on one line with its copy control (`aws-area.md`, entry 4). */
const ID_MIN_WIDTH = 320;

/**
 * The ids of an accepted message, each with its copy control; the sequence number only when there is one. A narrow
 * view writes them smaller, so a message ID and its control stay on one line there.
 */
function idItems({ messageId, sequenceNumber }: Published, narrow: boolean): { label: string; value: ReactNode }[] {
  const fitted = (value: ReactNode) => (narrow ? <Box fontSize="body-s">{value}</Box> : value);
  const items: { label: string; value: ReactNode }[] = [
    {
      label: 'Message ID',
      value: fitted(<CopyValue label="Message ID" value={messageId} kind="name" none={NONE} />),
    },
  ];
  if (sequenceNumber !== undefined) {
    items.push({
      label: 'Sequence number',
      value: fitted(
        <CopyToClipboard
          variant="inline"
          textToCopy={sequenceNumber}
          textToDisplay={<ValueText kind="name" value={sequenceNumber} />}
          copyButtonAriaLabel="Copy sequence number"
          copySuccessText="Sequence number copied"
          copyErrorText="Sequence number could not be copied"
          popoverRenderWithPortal={false}
        />,
      ),
    });
  }
  return items;
}

/** A failed read of the subscriptions; after a 501 its "Retry" is unavailable, as asking again cannot succeed. */
function SnapshotFailure({
  failure,
  connection,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, 'subscription list');
  if (failure.kind !== 'not-implemented') {
    return <ReadFailure state={state} onRetry={onRetry} />;
  }
  // `ReadFailure`'s layout, which has no unavailable "Retry".
  return (
    <Box textAlign="center" color="inherit">
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p" color="inherit">
          {state.detail}
        </Box>
      </SpaceBetween>
      <Box margin={{ top: 's' }}>
        <Button disabled disabledReason={notImplementedReason(failure.operation)}>
          Retry
        </Button>
      </Box>
    </Box>
  );
}

/** The subscriptions of the result's own read, drawn as on "Subscriptions" and without its actions. */
function Snapshot({ snapshot, connection }: { snapshot: PublishSnapshot; connection: AreaConnection }) {
  const narrow = useNarrowSubscriptions();
  const { page, deliveries } = snapshot;
  const subscriptions = page.value?.subscriptions ?? [];
  const deliveryOf = (subscription: Subscription) => {
    const read = deliveries[deliveryTargetKey(subscription)];
    if (deliveryProtocolOf(subscription.protocol) === undefined) {
      return <DeliveryStatus view={{ kind: 'other-protocol' }} connection={connection} />;
    }
    return read === undefined ? (
      <DeliveryStatus view={{ kind: 'checking' }} connection={connection} />
    ) : (
      <DeliveryStatus view={deliveryView(read)} connection={connection} onRetry={read.refresh} />
    );
  };
  const columns: TableProps.ColumnDefinition<Subscription>[] = [
    {
      id: 'protocol',
      header: 'Protocol',
      cell: (subscription) => <ValueText kind="fixed" value={subscription.protocol} />,
    },
    {
      id: 'endpoint',
      header: 'Endpoint',
      isRowHeader: true,
      minWidth: ENDPOINT_MIN_WIDTH,
      cell: (subscription) =>
        narrow ? (
          <SpaceBetween size="xs">
            <SubscriptionEndpoint subscription={subscription} />
            <div>
              <Box variant="awsui-key-label">Status</Box>
              <SubscriptionStatus subscription={subscription} />
            </div>
            <div>
              <Box variant="awsui-key-label">Delivery</Box>
              {deliveryOf(subscription)}
            </div>
          </SpaceBetween>
        ) : (
          <SubscriptionEndpoint subscription={subscription} />
        ),
    },
  ];
  // A narrow view has no room for these two beside the endpoint: each row says them under it instead.
  const wideColumns: typeof columns = [
    {
      id: 'status',
      header: 'Status',
      minWidth: STATUS_MIN_WIDTH,
      cell: (subscription) => <SubscriptionStatus subscription={subscription} />,
    },
    {
      id: 'delivery',
      header: 'Delivery',
      minWidth: DELIVERY_MIN_WIDTH,
      cell: deliveryOf,
    },
  ];
  let body: ReactNode;
  if (page.loading) {
    body = <StatusIndicator type="loading">Loading subscriptions</StatusIndicator>;
  } else if (page.failure !== undefined) {
    body = <SnapshotFailure failure={page.failure} connection={connection} onRetry={page.refresh} />;
  } else if (subscriptions.length > 0) {
    body = (
      <Table<Subscription>
        variant="borderless"
        items={subscriptions}
        columnDefinitions={narrow ? columns : [...columns, ...wideColumns]}
        wrapLines
        cellVerticalAlign="top"
        ariaLabels={{ tableLabel: SNAPSHOT_TITLE }}
      />
    );
  }
  const more = page.value?.nextToken !== undefined;
  // The result's own sentence says that there are none.
  if (body === undefined && !more) {
    return null;
  }
  return (
    <SpaceBetween size="xs">
      <Header variant="h3">{SNAPSHOT_TITLE}</Header>
      {body}
      {more && <Box color="text-body-secondary">{MORE_SUBSCRIPTIONS}</Box>}
    </SpaceBetween>
  );
}

const FAULT_WORDS = { true: 'Yes', false: 'No' } as const;

/** One entry's outcome: the ID it was submitted with and its status together, then what the answer says of it. */
function EntryResult({ entry }: { entry: EntryOutcome }) {
  const narrow = useNarrowSubscriptions();
  const details: { label: string; value: ReactNode }[] = [];
  let status = <StatusIndicator type="warning">No result in the answer</StatusIndicator>;
  if (entry.kind === 'published') {
    status = <StatusIndicator type="success">{PUBLISHED}</StatusIndicator>;
    details.push(...idItems(entry, narrow));
  } else if (entry.kind === 'failed') {
    status = <StatusIndicator type="error">Failed</StatusIndicator>;
    details.push(
      { label: 'Code', value: <ValueText kind="name" value={entry.code} none={NONE} /> },
      { label: 'Message', value: <ValueText kind="text" value={entry.message} none={NONE} /> },
      {
        label: 'Sender fault',
        value: entry.senderFault === undefined ? NONE : FAULT_WORDS[`${entry.senderFault}`],
      },
    );
  }
  return (
    <div role="group" aria-label={`Result of entry ${entry.id}`}>
      <SpaceBetween size="s">
        <SpaceBetween size="xxs">
          <KeyValuePairs
            items={[{ label: 'Entry ID', value: <ValueText kind="name" value={entry.id} none={NONE} /> }]}
          />
          {status}
        </SpaceBetween>
        {details.length > 0 && (
          <KeyValuePairs
            {...(entry.kind === 'published'
              ? { columns: 2, minColumnWidth: ID_MIN_WIDTH }
              : { columns: 3, minColumnWidth: 180 })}
            items={details}
          />
        )}
      </SpaceBetween>
    </div>
  );
}

/** The outcome of a publish that failed, after its heading: the emulator's code and message, or what did not answer. */
function FailureWords({
  result: { failure },
  engineOrigin,
}: {
  result: PublishResult & { kind: 'refused' };
  engineOrigin: string | undefined;
}) {
  if (failure.kind === 'other') {
    return <CodeAndMessage code={failure.code} message={failure.message} />;
  }
  const item = actionFailureItem(failure, 'Publishing', engineOrigin);
  return (
    <SpaceBetween size="xxxs">
      <Box variant="strong" color="inherit">
        {item.header}
      </Box>
      {item.content !== undefined && <span>{item.content}</span>}
    </SpaceBetween>
  );
}

function totalsType(entries: readonly EntryOutcome[]): 'success' | 'warning' | 'error' {
  if (entries.every((entry) => entry.kind === 'published')) {
    return 'success';
  }
  return entries.every((entry) => entry.kind === 'failed') ? 'error' : 'warning';
}

export interface PublishResultViewProps {
  result: PublishResult | undefined;
  snapshot: PublishSnapshot | undefined;
  topicArn: string;
  connection: AreaConnection;
}

/** "Result": nothing yet, what the emulator answered, or why nothing was published. */
export function PublishResultView({ result, snapshot, topicArn, connection }: PublishResultViewProps) {
  const narrow = useNarrowSubscriptions();
  const handleFollow = useFollow();
  const link = (
    <Link href={topicHref(topicArn)} onFollow={handleFollow}>
      See this topic&apos;s subscriptions
    </Link>
  );
  let body: ReactNode;
  switch (result?.kind) {
    case undefined:
      body = <Box color="text-status-inactive">Nothing published yet</Box>;
      break;
    case 'published':
      body = (
        <SpaceBetween size="m">
          <StatusIndicator type="success">{PUBLISHED}</StatusIndicator>
          <KeyValuePairs columns={2} minColumnWidth={ID_MIN_WIDTH} items={idItems(result.published, narrow)} />
          <SpaceBetween size="xxs">
            <AfterPublishing snapshot={snapshot} />
            {link}
          </SpaceBetween>
          {snapshot !== undefined && <Snapshot snapshot={snapshot} connection={connection} />}
        </SpaceBetween>
      );
      break;
    case 'batch':
      body = (
        <SpaceBetween size="l">
          <SpaceBetween size="m">
            <StatusIndicator type={totalsType(result.entries)}>{totalsOf(result.entries)}</StatusIndicator>
            {result.entries.some((entry) => entry.kind === 'published') && (
              <SpaceBetween size="xxs">
                <DeliveryGuidance>{BATCH_DELIVERS_WHERE_ALLOWED}</DeliveryGuidance>
                {link}
              </SpaceBetween>
            )}
          </SpaceBetween>
          <ColumnLayout columns={1} borders="horizontal">
            {result.entries.map((entry, index) => (
              // The entries of one result never move, so their place is their identity.
              <EntryResult key={index} entry={entry} />
            ))}
          </ColumnLayout>
        </SpaceBetween>
      );
      break;
    case 'refused':
      body = (
        <SpaceBetween size="xs">
          <StatusIndicator type="error">{NOT_PUBLISHED[result.mode]}</StatusIndicator>
          <div>
            <FailureWords result={result} engineOrigin={connection.engineOrigin} />
          </div>
        </SpaceBetween>
      );
      break;
  }
  return <Container header={<Header variant="h2">Result</Header>}>{body}</Container>;
}
