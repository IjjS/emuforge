import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import { unavailableRead, type UnavailableRead } from './ec2-read-unavailable';

// An optional choice of the volume form that outlives a lost connection (issue 868, requirement R2): what was chosen
// from an earlier connection is looked for in a fresh read, from the first page, before it may be submitted.

export interface VolumeChoice<T> {
  /** The choice as the field shows it, checked or not. */
  value: T | undefined;
  /** `value` may be submitted: nothing is chosen, or the choice was read over the present connection. */
  ready: boolean;
  /** The fresh read did not hold the previous choice, which is cleared. */
  missing: boolean;
  /** Why the check could not be made; `retry` repeats it. */
  failure: RequestFailure | undefined;
  /** The check or the field's own list was answered with 501: neither is read again over this connection. */
  refused: UnavailableRead | undefined;
  /** Tells that the field's own list was answered with 501, which ends the check too. */
  refuse: (failure: UnavailableRead) => void;
  choose: (value: T | undefined) => void;
  retry: () => void;
}

/** The choice of `source` with the option value `wanted`, its pages read in order until it is found. */
async function findChoice<T>(
  source: ChoiceSource<T>,
  endpoint: string,
  wanted: string,
  signal: AbortSignal,
): Promise<T | undefined> {
  let page = await source.read(endpoint, '', undefined, signal);
  for (;;) {
    const match = page.items.find((item) => source.optionOf(item).value === wanted);
    if (match !== undefined || page.next === undefined) return match;
    signal.throwIfAborted();
    const { next, readNext } = page;
    page = await (readNext?.(signal) ?? source.read(endpoint, '', next, signal));
    // As in the field's own list, a further page that comes back empty is the end, whatever token it carries.
    if (page.items.length === 0) return undefined;
  }
}

/** A number per mount, so a check of an earlier form is never used. */
let mounts = 0;

/** A choice of `source`, checked again on each `visit`: the count of connections the form has had. */
export function useVolumeChoice<T>(source: ChoiceSource<T>, visit: number): VolumeChoice<T> {
  const { key, endpoint } = source;
  const [mount] = useState(() => (mounts += 1));
  const [generation, setGeneration] = useState(0);
  const [held, setHeld] = useState<{ value: T | undefined; visit: number; missing: boolean }>({
    value: undefined,
    visit,
    missing: false,
  });
  const [refusal, setRefusal] = useState<{ failure: UnavailableRead; visit: number }>();
  const { value } = held;
  const ready = value === undefined || held.visit === visit;
  const wanted = value === undefined ? '' : source.optionOf(value).value;
  const refused = refusal?.visit === visit ? refusal.failure : undefined;

  const query = useQuery({
    // A refusal leaves the key of the check, so one still under way is dropped before its next page.
    queryKey: [...key, 'previous', wanted, endpoint, mount, visit, generation, refused !== undefined],
    queryFn: async ({ signal }) => ({
      match: await findChoice(source, endpoint ?? noEndpoint(), wanted, signal),
    }),
    enabled: !ready && endpoint !== undefined && refused === undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const failure = !ready && query.isError ? failureOf(query.error, source.operation) : undefined;
  const unavailable = unavailableRead(failure);

  if (!ready && query.data !== undefined) {
    const { match } = query.data;
    setHeld({ value: match, visit, missing: match === undefined });
  } else if (unavailable !== undefined && refused === undefined) {
    setRefusal({ failure: unavailable, visit });
  }

  return {
    value,
    ready,
    missing: held.missing,
    failure,
    refused,
    refuse: (next) => {
      setRefusal({ failure: next, visit });
    },
    choose: (next) => {
      setHeld({ value: next, visit, missing: false });
    },
    retry: () => {
      setGeneration((current) => current + 1);
    },
  };
}
