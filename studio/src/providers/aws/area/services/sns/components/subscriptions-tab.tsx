import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState, ReadFailure } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import {
  OPERATIONS,
  type AllowOutcome,
  type DeliveryProtocol,
  type Subscription,
  type SubscriptionSetting,
} from '../api';
import { endpointName, NONE, notImplementedReason, subscribeHref } from '../format';
import {
  deliveryTargetKey,
  failureOf,
  useAllowDelivery,
  useDelivery,
  useSubscriptionListing,
  useUnavailableOperations,
  useUnsubscribe,
} from '../queries';
import { CONFIRM_SUBSCRIPTION } from './confirm-subscription-dialog';
import { DeleteSubscriptionDialog } from './delete-subscription-dialog';
import { DELIVERY_MIN_WIDTH, DeliveryStatus, deliveryView, type DeliveryView } from './delivery-status';
import {
  deliveryProtocolOf,
  ENDPOINT_MIN_WIDTH,
  STATUS_MIN_WIDTH,
  SubscriptionEndpoint,
  SubscriptionStatus,
  useNarrowSubscriptions,
} from './subscription-endpoint';
import { SubscriptionSettings, type FilterPolicyRecovery } from './subscription-settings';

// S3's "Subscriptions" tab (issue 536, design task 1 steps 3 to 5 and task 5 step 1): the topic's subscriptions, a
// page of `ListSubscriptionsByTopic` at a time on its own tokens, each with whether the policy of its queue or
// function lets the topic deliver. A confirmed row can open its subscription settings. The topic page owns
// the settings writes, and the signal of the tab's own, so their results survive the tab unmounting.

export interface SubscriptionsTabProps {
  topicArn: string;
  topicName: string;
  /** The type of the topic as the page shows it, for the settings opened when it cannot be read again. */
  topicFifo: boolean;
  connection: AreaConnection;
  /** The topic page's signal, for the writes the tab starts: they and their results outlive the tab. */
  pageSignal: () => AbortSignal;
  onSaveSetting: (arn: string, setting: SubscriptionSetting, recovery?: FilterPolicyRecovery) => Promise<boolean>;
  settingsSave: {
    pending: { arn: string; setting: SubscriptionSetting } | undefined;
    unavailableArns: ReadonlySet<string>;
  };
  /** The topic's count of pending subscriptions: some may be on a page the table does not show. */
  pendingCount: number;
  /** The emulator answered 501 to `ConfirmSubscription`. */
  confirmUnavailable: boolean;
  /** Opens the topic page's "Confirm subscription", which needs no row. */
  onConfirmSubscription: () => void;
}

const DESCRIPTION =
  'Delivery says what the policy of the subscribed queue or function allows. The emulator delivers a notification only where that policy lets this topic deliver.';

/** The table's description: whose policy the finding is about, and what "-" under Delivery means for the others. */
const TABLE_DESCRIPTION = (
  <>
    <Box variant="span" display="block" color="inherit" fontWeight="bold">
      Amazon SQS and AWS Lambda subscriptions
    </Box>
    <Box variant="span" display="block" color="inherit">
      {DESCRIPTION}
    </Box>
    <Box variant="span" display="block" color="inherit" fontWeight="bold" margin={{ top: 'xxs' }}>
      Other protocols
    </Box>
    <Box variant="span" display="block" color="inherit">
      Studio does not check their delivery and shows &quot;{NONE}&quot;.
    </Box>
  </>
);
const ALLOW_REASON = 'Select a subscription whose delivery says No permission.';
const PENDING_REASON = 'A subscription that is pending confirmation has no ARN to delete it by.';
const SELECT_FIRST = 'Select a subscription';

/** What "Allow delivery" calls for a subscriber: without any one of them it cannot add the permission. */
const ALLOW_OPERATIONS: Record<DeliveryProtocol, readonly string[]> = {
  sqs: [OPERATIONS.getQueueUrl, OPERATIONS.getQueueAttributes, OPERATIONS.setQueueAttributes],
  lambda: [OPERATIONS.getPolicy, OPERATIONS.addPermission],
};

const SELECTED_DELIVERY = 'Delivery of the selected subscription';
const SELECT_FOR_DELIVERY = 'Select a subscription to see its delivery here.';

/** The disabled reason of "Allow delivery" on a row that reads "Cannot tell". */
function cannotTellReason(endpoint: string, reason: string): string {
  return `The policy of ${endpoint} is not one Studio evaluates: ${reason}.`;
}

interface Row {
  /** Unique on the page: the subscription's ARN, or for a pending one its protocol, endpoint and occurrence. */
  key: string;
  subscription: Subscription;
  /** The protocol whose delivery is read, or `undefined` for any other. */
  deliveryProtocol: DeliveryProtocol | undefined;
  /** The key of its delivery: two rows of one protocol and endpoint share it. */
  deliveryKey: string;
}

function rowsOf(subscriptions: readonly Subscription[]): Row[] {
  const seen = new Map<string, number>();
  return subscriptions.map((subscription) => {
    const base = subscription.pending
      ? `pending\n${subscription.protocol}\n${subscription.endpoint}`
      : subscription.arn;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return {
      key: count === 1 ? base : `${base}\n${String(count)}`,
      subscription,
      deliveryProtocol: deliveryProtocolOf(subscription.protocol),
      deliveryKey: deliveryTargetKey(subscription),
    };
  });
}

/** The header's counter: every subscription when one page holds them all, else what the page holds. */
function counterText(rows: number, partial: boolean): string {
  return partial ? `${String(rows)} on this page` : `(${String(rows)})`;
}

/** The result of "Allow delivery" in the Flashbar (design task 1 step 5). */
function allowItem(outcome: AllowOutcome, endpoint: string, topic: string): FlashItem {
  switch (outcome.outcome) {
    case 'added':
      return { type: 'success', content: `${endpoint} may now receive from ${topic}.` };
    case 'already-allowed':
      return { type: 'info', content: `${endpoint} already receives from ${topic}. Nothing was changed.` };
    case 'not-changed':
      return { type: 'warning', content: `The policy of ${endpoint} was not changed: ${outcome.reason}.` };
  }
}

/** A row's delivery as the tab knows it, and how to read it again. */
interface KnownDelivery {
  view: DeliveryView;
  retry: () => void;
}

/** The delivery says that the policy lets the topic send nothing yet: the one finding "Allow delivery" acts on. */
function isWithoutPermission(view: DeliveryView | undefined): boolean {
  return view?.kind === 'read' && view.delivery.kind === 'none';
}

/**
 * "Allow delivery" and "Retry" go once the policy is read again. Focus that was on one stays in `area`, on what the
 * policy now says; `press` is called when one is chosen.
 */
function useFocusStays(signature: string) {
  const area = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (pressed.current) {
      pressed.current = false;
      if (document.activeElement === null || document.activeElement === document.body) {
        area.current?.focus({ preventScroll: true });
      }
    }
  }, [signature]);
  const press = () => {
    pressed.current = true;
  };
  return { area, press };
}

interface RowDeliveryProps {
  row: Row;
  topicArn: string;
  connection: AreaConnection;
  /** The permission of this row's endpoint is being added. */
  allowing: boolean;
  /** The operation of "Allow delivery" on this row that the emulator answered 501 to. */
  missing: string | undefined;
  onAllow: (row: Row) => void;
  onView: (deliveryKey: string, known: KnownDelivery) => void;
}

/**
 * A row's "Delivery": read when the row is shown, and told to the tab, which decides "Allow delivery" by it. On
 * "No permission" the row has that action itself, an icon so the cell's text stays the finding alone.
 */
function RowDelivery({ row, topicArn, connection, allowing, missing, onAllow, onView }: RowDeliveryProps) {
  const protocol = row.deliveryProtocol;
  const read = useDelivery(
    connection.engineOrigin,
    topicArn,
    protocol ?? 'sqs',
    row.subscription.endpoint,
    protocol !== undefined,
  );
  const view: DeliveryView = protocol === undefined ? { kind: 'other-protocol' } : deliveryView(read);
  const signature = JSON.stringify(view);
  const { refresh } = read;
  useEffect(() => {
    onView(row.deliveryKey, { view: JSON.parse(signature) as DeliveryView, retry: refresh });
  }, [onView, row.deliveryKey, signature, refresh]);

  const canAllow = isWithoutPermission(view);
  const { area, press } = useFocusStays(JSON.stringify([signature, missing]));
  const handleRetry = () => {
    press();
    refresh();
  };

  const label = `Allow delivery to ${row.subscription.endpoint}`;
  return (
    <div ref={area} tabIndex={-1}>
      <SpaceBetween direction="horizontal" size="xxs" alignItems="center">
        <DeliveryStatus view={view} connection={connection} onRetry={handleRetry} />
        {canAllow && (
          <Button
            variant="inline-icon"
            iconName="unlocked"
            ariaLabel={label}
            nativeButtonAttributes={{ title: label }}
            loading={allowing}
            {...(missing !== undefined && { disabled: true, disabledReason: notImplementedReason(missing) })}
            onClick={() => {
              press();
              onAllow(row);
            }}
          />
        )}
      </SpaceBetween>
    </div>
  );
}

/**
 * The selected subscription's delivery and status under their labels, for a table too narrow to show every column at
 * once, with "Allow delivery" beside "No permission".
 */
function SelectedDelivery({
  row,
  known,
  connection,
  allowing,
  missing,
  onAllow,
}: {
  row: Row | undefined;
  known: KnownDelivery | undefined;
  connection: AreaConnection;
  /** The permission of the selected endpoint is being added. */
  allowing: boolean;
  /** The operation of "Allow delivery" on this row that the emulator answered 501 to. */
  missing: string | undefined;
  onAllow: (row: Row) => void;
}) {
  const { area, press } = useFocusStays(JSON.stringify([row?.key, known?.view, missing]));
  const name = row === undefined ? '' : endpointName(row.subscription.endpoint);
  return (
    <div ref={area} tabIndex={-1} role="group" aria-label={SELECTED_DELIVERY}>
      <SpaceBetween size="xs">
        {row !== undefined && <Box variant="awsui-key-label">{SELECTED_DELIVERY}</Box>}
        <SpaceBetween direction="horizontal" size="s" alignItems="end">
          <div role="status" data-testid="selected-delivery">
            {row === undefined ? (
              <Box color="text-body-secondary">{SELECT_FOR_DELIVERY}</Box>
            ) : (
              <SpaceBetween size="xxs">
                <ValueText kind="address" value={name} />
                {row.deliveryProtocol === undefined ? (
                  <Box color="text-body-secondary">
                    {`Studio does not check delivery for ${row.subscription.protocol}.`}
                  </Box>
                ) : (
                  <DeliveryStatus
                    view={known?.view ?? { kind: 'checking' }}
                    connection={connection}
                    {...(known === undefined
                      ? {}
                      : {
                          onRetry: () => {
                            press();
                            known.retry();
                          },
                        })}
                  />
                )}
              </SpaceBetween>
            )}
          </div>
          {row !== undefined && isWithoutPermission(known?.view) && (
            <Button
              variant="inline-link"
              ariaLabel={`Allow delivery to ${name}, the selected subscription`}
              loading={allowing}
              {...(missing !== undefined && { disabled: true, disabledReason: notImplementedReason(missing) })}
              onClick={() => {
                press();
                onAllow(row);
              }}
            >
              Allow delivery
            </Button>
          )}
        </SpaceBetween>
        {row !== undefined && (
          <div>
            <Box variant="awsui-key-label">Status</Box>
            <SubscriptionStatus subscription={row.subscription} />
          </div>
        )}
      </SpaceBetween>
    </div>
  );
}

/** What waits for a token, and the topic's "Confirm subscription", apart from the table's row actions. */
function PendingConfirmation({
  count,
  unavailable,
  onConfirm,
}: {
  count: number;
  unavailable: boolean;
  onConfirm: () => void;
}) {
  return (
    <Alert
      type="info"
      header="Waiting for a confirmation token"
      action={
        <Button
          disabled={unavailable}
          disabledReason={`Not implemented by the emulator: ${OPERATIONS.confirmSubscription}.`}
          onClick={onConfirm}
        >
          {CONFIRM_SUBSCRIPTION}
        </Button>
      }
    >
      <SpaceBetween size="xxs">
        <div>
          {count === 1
            ? '1 subscription of this topic is pending confirmation.'
            : `${String(count)} subscriptions of this topic are pending confirmation. Each has its own token.`}
          {unavailable && ` The emulator answered 501 Not Implemented for ${OPERATIONS.confirmSubscription}.`}
        </div>
        <div>{count === 1 ? 'It cannot be deleted while pending.' : 'They cannot be deleted while pending.'}</div>
      </SpaceBetween>
    </Alert>
  );
}

export function SubscriptionsTab({
  topicArn,
  topicName,
  topicFifo,
  connection,
  pageSignal,
  onSaveSetting,
  settingsSave,
  pendingCount,
  confirmUnavailable,
  onConfirmSubscription,
}: SubscriptionsTabProps) {
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const narrow = useNarrowSubscriptions();
  const allow = useAllowDelivery(connection.engineOrigin);
  const unsubscribe = useUnsubscribe(connection.engineOrigin);
  const { unavailable, remember } = useUnavailableOperations(connection.engineOrigin);
  const deleteUnavailable = unavailable.includes(OPERATIONS.unsubscribe);
  // "Create subscription" reads the topic before its form and would show this refusal alone.
  const createUnavailable = unavailable.includes(OPERATIONS.getTopicAttributes);
  const missingToAllow = (row: Row | undefined) =>
    row?.deliveryProtocol === undefined
      ? undefined
      : ALLOW_OPERATIONS[row.deliveryProtocol].find((operation) => unavailable.includes(operation));
  const [selectedKey, setSelectedKey] = useState<string>();
  const [settingsFor, setSettingsFor] = useState<Subscription>();
  const [settingsOpenings, setSettingsOpenings] = useState(0);
  const settingsButton = useRef<ButtonProps.Ref>(null);
  const createRef = useRef<ButtonProps.Ref>(null);
  const [deliveries, setDeliveries] = useState<Readonly<Record<string, KnownDelivery>>>({});
  /** The deliveries whose permission is being added, by their key. */
  const [allowing, setAllowing] = useState<ReadonlySet<string>>(() => new Set());
  /** The subscription the open dialog deletes: its own, so a list read meanwhile changes nothing of the dialog. */
  const [deleteTarget, setDeleteTarget] = useState<Subscription>();
  const [deleting, setDeleting] = useState(false);
  const [deletions, setDeletions] = useState(0);

  const listing = useSubscriptionListing(connection.engineOrigin, topicArn);
  const { items, currentPage, goToPage } = listing;
  const loaded = items !== undefined && !listing.loading;
  const rows = rowsOf(items ?? []);
  // The counts and the list are read apart, so either can know of a pending subscription first.
  const pendingShown = Math.max(pendingCount, rows.filter((row) => row.subscription.pending).length);
  // The selection stays through a read of the page and goes once an answer lacks its subscription.
  const selected = rows.find((row) => row.key === selectedKey);
  if (loaded && selectedKey !== undefined && selected === undefined) {
    setSelectedKey(undefined);
  }
  if (
    settingsFor !== undefined &&
    loaded &&
    listing.failure === undefined &&
    !rows.some((row) => row.subscription.arn === settingsFor.arn)
  ) {
    setSettingsFor(undefined);
    setSelectedKey(undefined);
  }
  const selectedDelivery = selected === undefined ? undefined : deliveries[selected.deliveryKey];
  const selectedView = selectedDelivery?.view;
  const canAllow = isWithoutPermission(selectedView);
  const selectedMissing = missingToAllow(selected);
  let allowReason = ALLOW_REASON;
  if (canAllow && selectedMissing !== undefined) {
    allowReason = notImplementedReason(selectedMissing);
  } else if (selected !== undefined && selectedView?.kind === 'read' && selectedView.delivery.kind === 'unknown') {
    allowReason = cannotTellReason(endpointName(selected.subscription.endpoint), selectedView.delivery.reason);
  }

  const handleView = useCallback((deliveryKey: string, known: KnownDelivery) => {
    setDeliveries((current) =>
      current[deliveryKey]?.retry === known.retry &&
      JSON.stringify(current[deliveryKey].view) === JSON.stringify(known.view)
        ? current
        : { ...current, [deliveryKey]: known },
    );
  }, []);

  // The closing dialog gives focus back to "Delete", which has nothing selected any more. "Create subscription" is the
  // table's control that takes the focus in every state, also when it is unavailable, as it says why.
  useLayoutEffect(() => {
    if (deletions > 0) {
      createRef.current?.focus();
    }
  }, [deletions]);

  const handleRetry = useCallback(() => {
    setSelectedKey(undefined);
    goToPage(currentPage);
  }, [goToPage, currentPage]);

  // The list is read again once the connection is connected again, after a failed read or a lost connection, with the
  // selection kept; kept from the previous render, as React's own pattern for it, so the change is acted on once.
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  const down = connection.result !== undefined && !connected;
  const [wasDown, setWasDown] = useState(down);
  if (down && !wasDown) {
    setWasDown(true);
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && (listing.failure !== undefined || wasDown)) {
      setWasDown(false);
      listing.refresh();
    }
  }

  /** "Allow delivery" for `row`, from the row itself or, for the selected one, from the table's actions. */
  const handleAllow = (row: Row) => {
    const { deliveryProtocol: protocol, deliveryKey } = row;
    if (
      protocol === undefined ||
      allowing.has(deliveryKey) ||
      missingToAllow(row) !== undefined ||
      !isWithoutPermission(deliveries[deliveryKey]?.view)
    ) {
      return;
    }
    const endpoint = row.subscription.endpoint;
    const name = endpointName(endpoint);
    const signal = pageSignal();
    const setDone = () => {
      setAllowing((current) => new Set([...current].filter((key) => key !== deliveryKey)));
    };
    setAllowing((current) => new Set([...current, deliveryKey]));
    allow({ topicArn, protocol, endpoint }, signal).then(
      (outcome) => {
        if (signal.aborted) {
          return;
        }
        setDone();
        flash.show([allowItem(outcome, name, topicName)]);
      },
      (error: unknown) => {
        if (signal.aborted) {
          return;
        }
        setDone();
        const operation = protocol === 'sqs' ? OPERATIONS.setQueueAttributes : OPERATIONS.addPermission;
        const failure = failureOf(error, operation);
        remember(failure);
        flash.show([actionFailureItem(failure, `Allow delivery to ${name}`, connection.engineOrigin)]);
      },
    );
  };

  const handleDelete = () => {
    if (deleteTarget === undefined || deleteTarget.pending) {
      return;
    }
    // Whole for a URL, so it is broken as an address.
    const name = <ValueText kind="address" value={endpointName(deleteTarget.endpoint)} />;
    const signal = pageSignal();
    setDeleting(true);
    unsubscribe(deleteTarget.arn, signal).then(
      () => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        setDeleteTarget(undefined);
        setSelectedKey(undefined);
        setDeletions((current) => current + 1);
        flash.show([{ type: 'success', content: <>Deleted the subscription of {name}</> }]);
      },
      (error: unknown) => {
        if (signal.aborted) {
          return;
        }
        setDeleting(false);
        setDeleteTarget(undefined);
        const failure = failureOf(error, OPERATIONS.unsubscribe);
        remember(failure);
        const item = actionFailureItem(failure, 'Delete the subscription', connection.engineOrigin);
        flash.show([
          failure.kind === 'other' ? { ...item, header: <>Delete the subscription of {name} failed</> } : item,
        ]);
      },
    );
  };

  const handlePageChange = ({ detail }: { detail: { currentPageIndex: number } }) => {
    setSettingsFor(undefined);
    setSelectedKey(undefined);
    goToPage(detail.currentPageIndex);
  };

  const columns: TableProps.ColumnDefinition<Row>[] = [
    {
      id: 'protocol',
      header: 'Protocol',
      cell: (row) => <ValueText kind="fixed" value={row.subscription.protocol} />,
    },
    {
      id: 'endpoint',
      header: 'Endpoint',
      isRowHeader: true,
      minWidth: ENDPOINT_MIN_WIDTH,
      cell: (row) => <SubscriptionEndpoint subscription={row.subscription} />,
    },
    {
      id: 'status',
      header: 'Status',
      minWidth: STATUS_MIN_WIDTH,
      cell: (row) => <SubscriptionStatus subscription={row.subscription} />,
    },
    {
      id: 'delivery',
      header: 'Delivery',
      minWidth: DELIVERY_MIN_WIDTH,
      cell: (row) => (
        <RowDelivery
          row={row}
          topicArn={topicArn}
          connection={connection}
          allowing={allowing.has(row.deliveryKey)}
          missing={missingToAllow(row)}
          onAllow={handleAllow}
          onView={handleView}
        />
      ),
    },
  ];

  const createButton = (primary: boolean) => (
    <Button
      ref={primary ? createRef : null}
      variant={primary ? 'primary' : 'normal'}
      href={subscribeHref(topicArn)}
      disabled={createUnavailable}
      disabledReason={notImplementedReason(OPERATIONS.getTopicAttributes)}
      onFollow={handleFollow}
    >
      Create subscription
    </Button>
  );

  let empty = null;
  if (listing.failure !== undefined) {
    const state = readFailureState(listing.failure, connection, 'subscription list');
    empty =
      listing.failure.kind === 'not-implemented' ? (
        // `ReadFailure`'s layout, its "Retry" unavailable: asking again cannot succeed.
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xxs">
            <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
            <Box variant="p" color="inherit">
              {state.detail}
            </Box>
          </SpaceBetween>
          <Box margin={{ top: 's' }}>
            <Button disabled disabledReason={notImplementedReason(listing.failure.operation)}>
              Retry
            </Button>
          </Box>
        </Box>
      ) : (
        <ReadFailure state={state} onRetry={handleRetry} />
      );
  } else if (items !== undefined && items.length === 0) {
    empty = (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            No subscriptions
          </Box>
          <Box variant="p" color="inherit">
            Nothing published to this topic is delivered anywhere yet.
          </Box>
        </SpaceBetween>
        <Box margin={{ top: 's' }}>{createButton(false)}</Box>
      </Box>
    );
  }

  let deleteReason = SELECT_FIRST;
  if (deleteUnavailable) {
    deleteReason = notImplementedReason(OPERATIONS.unsubscribe);
  } else if (selected?.subscription.pending === true) {
    deleteReason = PENDING_REASON;
  }

  const settingsTarget = selected?.subscription;
  const canOpenSettings = settingsTarget !== undefined && !settingsTarget.pending && settingsTarget.arn !== '';

  return (
    <SpaceBetween size="l">
      {pendingShown > 0 && (
        <PendingConfirmation count={pendingShown} unavailable={confirmUnavailable} onConfirm={onConfirmSubscription} />
      )}
      <Table<Row>
        items={rows}
        trackBy="key"
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          const key = detail.selectedItems[0]?.key;
          if (key !== selectedKey) {
            setSettingsFor(undefined);
            setSelectedKey(key);
          }
        }}
        ariaLabels={{
          selectionGroupLabel: 'Subscription selection',
          itemSelectionLabel: (_, row) => `${row.subscription.protocol} ${row.subscription.endpoint}`,
        }}
        columnDefinitions={columns}
        wrapLines
        loading={listing.failure === undefined && items === undefined}
        loadingText="Loading subscriptions"
        empty={empty}
        header={
          <Header
            variant="h2"
            counter={items === undefined ? undefined : counterText(items.length, listing.openEnd || currentPage > 1)}
            description={TABLE_DESCRIPTION}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  ref={settingsButton}
                  disabled={!canOpenSettings}
                  disabledReason={
                    settingsTarget === undefined ? 'Select a subscription.' : 'A pending subscription has no ARN.'
                  }
                  onClick={() => {
                    if (canOpenSettings) {
                      setSettingsFor(settingsTarget);
                      setSettingsOpenings((current) => current + 1);
                    }
                  }}
                >
                  Subscription settings
                </Button>
                <Button
                  disabled={!canAllow || selectedMissing !== undefined}
                  disabledReason={allowReason}
                  loading={selected !== undefined && allowing.has(selected.deliveryKey)}
                  onClick={() => {
                    if (selected !== undefined) {
                      handleAllow(selected);
                    }
                  }}
                >
                  Allow delivery
                </Button>
                <Button
                  disabled={deleteUnavailable || selected === undefined || selected.subscription.pending}
                  disabledReason={deleteReason}
                  onClick={() => {
                    setDeleteTarget(selected?.subscription);
                  }}
                >
                  Delete
                </Button>
                {createButton(true)}
              </SpaceBetween>
            }
          >
            Subscriptions
          </Header>
        }
        filter={
          narrow && rows.length > 0 ? (
            <SelectedDelivery
              row={selected}
              known={selectedDelivery}
              connection={connection}
              allowing={selected !== undefined && allowing.has(selected.deliveryKey)}
              missing={selectedMissing}
              onAllow={handleAllow}
            />
          ) : undefined
        }
        pagination={
          <Pagination
            currentPageIndex={currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={!loaded}
            ariaLabels={{
              nextPageLabel: 'Next page',
              previousPageLabel: 'Previous page',
              pageLabel: (page) => `Page ${String(page)}`,
            }}
            onChange={handlePageChange}
          />
        }
      />
      {settingsFor !== undefined && (
        <SubscriptionSettings
          key={settingsFor.arn}
          subscription={settingsFor}
          topicArn={topicArn}
          topicFifo={topicFifo}
          connection={connection}
          openings={settingsOpenings}
          onSave={onSaveSetting}
          pending={settingsSave.pending}
          saveUnavailable={settingsSave.unavailableArns.has(settingsFor.arn)}
          onClose={() => {
            setSettingsFor(undefined);
            settingsButton.current?.focus();
          }}
        />
      )}
      <DeleteSubscriptionDialog
        visible={deleteTarget !== undefined}
        endpointName={endpointName(deleteTarget?.endpoint ?? '')}
        topicName={topicName}
        hasPolicy={deleteTarget === undefined || deliveryProtocolOf(deleteTarget.protocol) !== undefined}
        pending={deleting}
        onConfirm={handleDelete}
        onDismiss={() => {
          setDeleteTarget(undefined);
        }}
      />
    </SpaceBetween>
  );
}
