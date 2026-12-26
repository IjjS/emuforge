import Link from '@cloudscape-design/components/link';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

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
