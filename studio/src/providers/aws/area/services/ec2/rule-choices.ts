import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { ChoiceSource } from '../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { EC2_KEYS } from './queries';
import { DESCRIBE_MANAGED_PREFIX_LISTS, listManagedPrefixListChoices, type PrefixListChoice } from './rule-choices-api';

/** The managed prefix lists as a field's source, read again from the first page on every opening. */
export function prefixListChoices(endpoint: string | undefined): ChoiceSource<PrefixListChoice> {
  return {
    key: EC2_KEYS.choices('prefix-lists'),
    endpoint,
    operation: DESCRIBE_MANAGED_PREFIX_LISTS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const page = await listManagedPrefixListChoices(at, token, signal);
      return page.nextToken === undefined ? { items: page.choices } : { items: page.choices, next: page.nextToken };
    },
    optionOf: ({ id, name, family, owner }) => ({
      value: id,
      label: name ?? id,
      description: [id, family, owner === undefined ? undefined : `Owner ${owner}`].filter(Boolean).join(' · '),
    }),
  };
}

/** What the field's own list says of the ID a rule names. */
export interface RulePeer<T> {
  item: T | undefined;
  /** The whole list was read without it. */
  missing: boolean;
  /** Why the list did not tell. */
  failure: RequestFailure | undefined;
  retry: () => void;
}

/** A number per mount, so a read of an earlier mount is never shown. */
let mounts = 0;

/**
 * The peer `id` a rule names now, looked for in the pages of `source` from the first until it is found, so the field
 * says what the rule allows before its list is opened. Read once per `visit` and for each `retry`; opening the list
 * reads it afresh on its own.
 */
export function useRulePeer<T extends { id: string }>(
  { key, endpoint, operation, read }: ChoiceSource<T>,
  id: string,
  visit: number,
  enabled: boolean,
): RulePeer<T> {
  const [mount] = useState(() => (mounts += 1));
  const query = useQuery({
    queryKey: [...key, 'peer', id, endpoint, mount, visit],
    queryFn: async ({ signal }) => {
      if (endpoint === undefined) noEndpoint();
      let page = await read(endpoint, '', undefined, signal);
      for (let first = true; ; first = false) {
        const item = page.items.find((each) => each.id === id);
        if (item !== undefined) return item;
        const { next, readNext } = page;
        // As the field ends a list: no token, or a further page that came back empty.
        if (next === undefined || (!first && page.items.length === 0)) return null;
        page = await (readNext?.(signal) ?? read(endpoint, '', next, signal));
      }
    },
    enabled: enabled && endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return {
    item: query.data ?? undefined,
    missing: query.data === null,
    failure: query.isError ? failureOf(query.error, operation) : undefined,
    retry: () => void query.refetch(),
  };
}
