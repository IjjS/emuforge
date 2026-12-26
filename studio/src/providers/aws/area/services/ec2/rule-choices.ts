import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { readSecurityGroupsById } from '../../components/security-group-choices';
import type { ChoiceSource } from '../../components/use-paged-choices';
import { noEndpoint } from '../../components/use-token-listing';
import type { GroupChoice } from './choices-api';
import { EC2_KEYS } from './queries';
import {
  DESCRIBE_MANAGED_PREFIX_LISTS,
  getManagedPrefixListChoice,
  listManagedPrefixListChoices,
  type PrefixListChoice,
} from './rule-choices-api';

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

/** What a rule's peer is besides its ID, or none when the emulator does not hold it. */
export type PeerReader<T> = (endpoint: string, id: string, signal: AbortSignal) => Promise<T | undefined>;

export const readPeerGroup: PeerReader<GroupChoice> = async (endpoint, id, signal) =>
  (await readSecurityGroupsById(endpoint, [id], signal)).find((group) => group.id === id);

export const readPeerPrefixList: PeerReader<PrefixListChoice> = getManagedPrefixListChoice;

/** A number per mount, so a read of an earlier mount is never shown. */
let mounts = 0;

/**
 * The peer `id` a rule names now, read when its field appears and again for each `visit`, so the field says what the
 * rule allows before its list is ever opened. `failed` when the read did not tell.
 */
export function useRulePeer<T>(
  read: PeerReader<T>,
  { key, endpoint }: Pick<ChoiceSource<T>, 'key' | 'endpoint'>,
  id: string,
  visit: number,
  enabled: boolean,
): { item: T | undefined; failed: boolean } {
  const [mount] = useState(() => (mounts += 1));
  const query = useQuery({
    queryKey: [...key, 'peer', id, endpoint, mount, visit],
    queryFn: async ({ signal }) =>
      endpoint === undefined ? noEndpoint() : ((await read(endpoint, id, signal)) ?? null),
    enabled: enabled && endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return { item: query.data ?? undefined, failed: query.isError };
}
