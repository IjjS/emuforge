import Link from '@cloudscape-design/components/link';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useSyncExternalStore } from 'react';

import { functionPath, queuePath } from '../../../components/resource-paths';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import type { DeliveryProtocol, Subscription } from '../api';
import { endpointName } from '../format';

// How a subscription's own values are drawn wherever subscriptions are listed (issue 546): its endpoint, a link where
// Studio has the resource's page, and its status. Its delivery is `delivery-status.tsx`'s.

/** The protocol whose delivery Studio reads, or `undefined` for any other. */
// eslint-disable-next-line react-refresh/only-export-components -- which endpoints have a page and the component that links them are one module (issue 546)
export function deliveryProtocolOf(protocol: string): DeliveryProtocol | undefined {
  return protocol === 'sqs' || protocol === 'lambda' ? protocol : undefined;
}

/** An endpoint keeps room for a queue's or a function's name (`aws-area.md`, entry 4). */
export const ENDPOINT_MIN_WIDTH = '28ch';

const STATUS_LABELS = ['Confirmed', 'Pending confirmation'] as const;

/** The characters a label's column adds to the label: the icon, its gap and the cell's padding. */
const LABEL_ROOM = 8;

/**
 * A status column keeps room for its longest label with the indicator's icon and gap before it and the cell's padding
 * on both sides, so no label breaks inside a word (`aws-area.md`, entry 4: a fixed word's column is as wide as its
 * longest word). The icon and its gap take about two characters, the padding about six.
 */
// eslint-disable-next-line react-refresh/only-export-components -- a column's room and what it shows are one module (issue 546)
export function labelColumnWidth(labels: readonly string[]): string {
  return `${String(Math.max(...labels.map((label) => label.length)) + LABEL_ROOM)}ch`;
}

// eslint-disable-next-line react-refresh/only-export-components -- a column's room and what it shows are one module (issue 546)
export const STATUS_MIN_WIDTH = labelColumnWidth(STATUS_LABELS);

/** Where a table of subscriptions may not show every column at once. */
const NARROW_VIEWPORT = '(width < 1120px)';

function subscribeToNarrowViewport(onChange: () => void) {
  const media = window.matchMedia?.(NARROW_VIEWPORT);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

function isNarrowViewport() {
  return window.matchMedia?.(NARROW_VIEWPORT).matches ?? false;
}

/** The view is too narrow for every column: a subscription's status and delivery are said where they are seen. */
// eslint-disable-next-line react-refresh/only-export-components -- a table's room and what it shows are one module (issue 546)
export function useNarrowSubscriptions(): boolean {
  return useSyncExternalStore(subscribeToNarrowViewport, isNarrowViewport);
}

/** The endpoint as it came; a queue's or a function's leads to its page. */
export function SubscriptionEndpoint({ subscription }: { subscription: Subscription }) {
  const handleFollow = useFollow();
  const { endpoint } = subscription;
  const value = <ValueText kind="address" value={endpoint} />;
  const protocol = deliveryProtocolOf(subscription.protocol);
  if (protocol === undefined) {
    return value;
  }
  const name = endpointName(endpoint);
  return (
    <Link href={protocol === 'sqs' ? queuePath(name) : functionPath(name)} onFollow={handleFollow}>
      {value}
    </Link>
  );
}

/** "Confirmed", or "Pending confirmation" for a subscription that has no ARN yet. */
export function SubscriptionStatus({ subscription }: { subscription: Subscription }) {
  return subscription.pending ? (
    <StatusIndicator type="pending">Pending confirmation</StatusIndicator>
  ) : (
    <StatusIndicator type="success">Confirmed</StatusIndicator>
  );
}
