import { useState } from 'react';

import { useTokenListing } from '../../../../components/use-token-listing';
import { ACM_KEY, useResourceRead } from '../../shared/queries';
import { ACCOUNT_OPERATIONS, describeAcmeAccount, listAcmeAccounts } from './api';

export function useAccountListing(endpoint: string | undefined, endpointArn: string) {
  const [visit, setVisit] = useState(0);
  const listing = useTokenListing({
    key: [...ACM_KEY, ACCOUNT_OPERATIONS.list, endpointArn, visit],
    endpoint,
    operation: ACCOUNT_OPERATIONS.list,
    read: (at, token, signal) => listAcmeAccounts(at, endpointArn, token, signal),
  });
  return { ...listing, refreshFromStart: () => setVisit((current) => current + 1) };
}

/** One account of the endpoint a page is open for. Another endpoint is another page, with reads of its own. */
export function useAccount(endpoint: string | undefined, endpointArn: string, accountUrl: string) {
  return useResourceRead(endpoint, accountUrl, ACCOUNT_OPERATIONS.describe, (at, url, signal) =>
    describeAcmeAccount(at, endpointArn, url, signal),
  );
}
