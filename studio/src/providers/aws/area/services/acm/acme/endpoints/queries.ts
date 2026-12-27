import { useState } from 'react';

import { useTokenListing } from '../../../../components/use-token-listing';
import { ACM_KEY, useResourceRead } from '../../shared/queries';
import { describeAcmeEndpoint, ENDPOINT_OPERATIONS, listAcmeEndpoints } from './api';

export function useEndpointListing(endpoint: string | undefined) {
  const [visit, setVisit] = useState(0);
  const listing = useTokenListing({
    key: [...ACM_KEY, ENDPOINT_OPERATIONS.list, visit],
    endpoint,
    operation: ENDPOINT_OPERATIONS.list,
    read: listAcmeEndpoints,
  });
  return { ...listing, refreshFromStart: () => setVisit((current) => current + 1) };
}

export function useAcmeEndpoint(endpoint: string | undefined, arn: string) {
  return useResourceRead(endpoint, arn, ENDPOINT_OPERATIONS.describe, describeAcmeEndpoint);
}
