import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { AreaConnection } from '../../components/emulator-line';
import { usePageFlash } from '../../components/page-flash';
import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { DESCRIBE_REGIONS, listRoutingRegions, type RoutingRegion } from '../../lib/ec2-regions';
import { REGION_PARAMETER } from './paths';
import { connectionFailure } from './queries';
import { DEFAULT_REGION } from './region';

/**
 * The signing Region the address of a KMS screen names. Only an accepted scope has a `region`, so nothing can be sent
 * for a Region that is still checked, could not be checked or is not one the emulator returns.
 */
export type RegionScope = {
  /** One more each time the address names another Region, so an earlier visit's reads and results are told apart. */
  visit: number;
  /** The Region was looked up again on request, whatever the frame last said of the connection. */
  attempted: boolean;
  /** Writes `region` into the address as its one Region parameter. */
  choose: (region: string) => void;
  /** Looks the address's Region up again. */
  retry: () => void;
} & (
  | {
      status: 'accepted';
      /** What the requests and links take; `undefined` for an address without a Region, which means the default. */
      region: string | undefined;
      choice: RoutingRegion;
    }
  | { status: 'checking'; choice: RoutingRegion }
  | { status: 'failed'; choice: RoutingRegion; failure: RequestFailure }
  | { status: 'invalid'; choice: undefined }
);

let mounts = 0;

export function useRegionScope(connection: AreaConnection): RegionScope {
  const [query, setQuery] = useSearchParams();
  const values = query.getAll(REGION_PARAMETER);
  const address = JSON.stringify(values);
  const [mount] = useState(() => (mounts += 1));
  const [stored, setStored] = useState({ address, visit: 0, attempt: 0 });
  const current = stored.address === address ? stored : { address, visit: stored.visit + 1, attempt: 0 };
  if (current !== stored) setStored(current);
  const { visit, attempt } = current;

  // A change of the query alone keeps the area's flash, so a result of the Region left is taken away here.
  const flash = usePageFlash();
  const shownVisit = useRef(visit);
  useLayoutEffect(() => {
    if (shownVisit.current === visit) return;
    shownVisit.current = visit;
    flash.show([{ type: 'info', content: '' }], (retire) => retire());
  }, [flash, visit]);

  const endpoint = connection.engineOrigin;
  const named = values.length === 1 && values[0] !== '' ? values[0] : undefined;
  const offline = connectionFailure(connection, DESCRIBE_REGIONS);
  const lookup = useQuery({
    queryKey: ['kms', 'region-scope', endpoint, address, mount, visit, attempt],
    queryFn: ({ signal }) => listRoutingRegions(endpoint ?? noEndpoint(), signal),
    enabled: named !== undefined && endpoint !== undefined && (offline === undefined || attempt > 0),
    // One lookup accepts one visit: a later background read must not take an open page away.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
  });

  const retry = () => setStored((latest) => ({ ...latest, attempt: latest.attempt + 1 }));
  const listed = lookup.data?.find(({ name }) => name === named);
  const invalid = values.length > 0 && (named === undefined || (lookup.data !== undefined && listed === undefined));
  const choose = (region: string) => {
    if (region === named) {
      if (listed === undefined) retry();
      return;
    }
    const next = new URLSearchParams(query);
    next.set(REGION_PARAMETER, region);
    setQuery(next, { replace: invalid });
  };
  const shared = { visit, attempted: attempt > 0, choose, retry };

  if (values.length === 0) {
    return { ...shared, status: 'accepted', region: undefined, choice: { name: DEFAULT_REGION } };
  }
  if (invalid || named === undefined) return { ...shared, status: 'invalid', choice: undefined };
  if (listed !== undefined) return { ...shared, status: 'accepted', region: named, choice: listed };
  const choice = { name: named };
  if (lookup.isError) {
    return { ...shared, status: 'failed', choice, failure: failureOf(lookup.error, DESCRIBE_REGIONS) };
  }
  if (offline !== undefined && attempt === 0) return { ...shared, status: 'failed', choice, failure: offline };
  return { ...shared, status: 'checking', choice };
}
