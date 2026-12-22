import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTokenListing } from '../../components/use-token-listing';
import { EXCLUSIONS_PAGE_SIZE, LIST_EXCLUSIONS, listExclusions } from './exclusions-api';

export function useExclusionsListing(endpoint: string | undefined) {
  const client = useQueryClient();
  const [visit, setVisit] = useState(0);
  const key = ['ecr', LIST_EXCLUSIONS, endpoint, EXCLUSIONS_PAGE_SIZE] as const;
  const listing = useTokenListing({
    endpoint,
    key: [...key, visit],
    operation: LIST_EXCLUSIONS,
    read: async (at, token, signal) => {
      const page = await listExclusions(at, token, signal);
      signal.throwIfAborted();
      return page;
    },
  });

  async function reloadFirstPage(signal: AbortSignal) {
    await client.cancelQueries({ queryKey: key });
    await client.invalidateQueries({ queryKey: key, refetchType: 'none' });
    if (!signal.aborted) setVisit((current) => current + 1);
  }

  return { ...listing, reloadFirstPage };
}
