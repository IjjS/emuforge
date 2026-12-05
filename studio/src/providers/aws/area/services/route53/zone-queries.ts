import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { ROUTE53_KEY } from './queries';
import { LIST_RECORDS, listRecords } from './records-api';
import { LIST_ZONE_TAGS, listZoneTags } from './tags-api';

export function useRecordListing(endpoint: string | undefined, zoneId: string, enabled = true) {
  return useTokenListing({
    key: [...ROUTE53_KEY, 'zone', zoneId, 'records'],
    endpoint,
    enabled,
    operation: LIST_RECORDS,
    read: (origin, token, signal) => listRecords(origin, zoneId, token, signal),
  });
}

let mounts = 0;

export function useZoneTags(endpoint: string | undefined, zoneId: string, enabled = true) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const query = useQuery({
    queryKey: [...ROUTE53_KEY, 'zone', zoneId, 'tags', endpoint, mount, visit],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : listZoneTags(endpoint, zoneId, signal)),
    enabled: enabled && endpoint !== undefined,
    gcTime: 0,
    retry: false,
  });

  return {
    items: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, LIST_ZONE_TAGS) : undefined,
    loading: enabled && query.isPending,
    refresh: () => setVisit((current) => current + 1),
  };
}
