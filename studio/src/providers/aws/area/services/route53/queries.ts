import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { isHostedZoneId } from './paths';
import { listHostedZones, OPERATIONS, readHostedZone } from './zones-api';

export const ROUTE53_KEY = ['aws', 'route53'] as const;
const ZONES_KEY = [...ROUTE53_KEY, 'zones'] as const;
const zoneKey = (id: string) => [...ROUTE53_KEY, 'zone', id] as const;

export function useHostedZoneListing(endpoint: string | undefined) {
  return useTokenListing({
    key: ZONES_KEY,
    endpoint,
    operation: OPERATIONS.listHostedZones,
    read: listHostedZones,
  });
}

let mounts = 0;

export function useHostedZone(endpoint: string | undefined, id: string) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const valid = isHostedZoneId(id);
  const query = useQuery({
    queryKey: [...zoneKey(id), endpoint, mount, visit],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : readHostedZone(endpoint, id, signal)),
    enabled: valid && endpoint !== undefined,
    gcTime: 0,
    retry: false,
  });

  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.readHostedZone) : undefined,
    loading: valid && query.isPending,
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useInvalidateHostedZoneReads() {
  const client = useQueryClient();
  return (id: string) => {
    void client.invalidateQueries({ queryKey: ZONES_KEY, refetchType: 'none' });
    void client.invalidateQueries({ queryKey: zoneKey(id), refetchType: 'none' });
  };
}
