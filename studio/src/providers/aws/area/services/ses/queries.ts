import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { getEmailIdentity, listEmailIdentities, OPERATIONS } from './api';

const SES_KEY = ['aws', 'ses'] as const;
const IDENTITIES_KEY = [...SES_KEY, 'identities'] as const;
const identityKey = (name: string | undefined) => [...SES_KEY, 'identity', name] as const;

export function useEmailIdentityListing(endpoint: string | undefined) {
  const [history, setHistory] = useState(0);
  const listing = useTokenListing({
    key: [...IDENTITIES_KEY, history],
    endpoint,
    operation: OPERATIONS.listEmailIdentities,
    read: listEmailIdentities,
  });

  return { ...listing, refreshFromStart: () => setHistory((current) => current + 1) };
}

let mounts = 0;

/** A new visit, or a new consumer such as an edit dialog, reads the identity again. */
export function useEmailIdentity(endpoint: string | undefined, name: string | undefined) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const query = useQuery({
    queryKey: [...identityKey(name), endpoint, mount, visit],
    queryFn: ({ signal }) =>
      endpoint === undefined || name === undefined ? noEndpoint() : getEmailIdentity(endpoint, name, signal),
    enabled: name !== undefined && endpoint !== undefined,
    gcTime: 0,
    retry: false,
  });

  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.getEmailIdentity) : undefined,
    loading: name !== undefined && query.isPending,
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useInvalidateEmailIdentityReads() {
  const client = useQueryClient();
  return (name: string) => {
    void client.invalidateQueries({ queryKey: IDENTITIES_KEY, refetchType: 'none' });
    void client.invalidateQueries({ queryKey: identityKey(name), refetchType: 'none' });
  };
}
