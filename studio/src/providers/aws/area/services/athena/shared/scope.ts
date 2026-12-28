import { useLocation, useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { withWorkGroup, workGroupFrom } from '../paths';
import { useAthenaRead } from '../queries';
import { findScopeGroup, LIST_WORK_GROUPS, type ListedWorkGroup } from './work-groups';

/**
 * The work group a page of SQL is about:
 * - `resolving`: the lists are read until the group is found, also when read again after it was not, or the engine's
 *   address is still waited for;
 * - `listed`: `group` is it. Send its name with every request;
 * - `missing`: the address names a group that the whole list does not hold. No other group stands in for it;
 * - `unchosen`: the address names none and `primary` is not listed;
 * - `failed`: the lists could not be read, so nothing is known of the group.
 */
export type WorkGroupScope = {
  /** The name in the address, as written. */
  requested: string | undefined;
  refresh: () => void;
  /** Move this page to another group: a new address, so another visit. */
  choose: (name: string) => void;
} & (
  | { state: 'listed'; group: ListedWorkGroup; failure?: undefined }
  | { state: 'failed'; group?: undefined; failure: RequestFailure }
  | { state: 'resolving' | 'missing' | 'unchosen'; group?: undefined; failure?: undefined }
);

/** The scope of the page's address: the group it names, or `primary` when it names none. */
export function useWorkGroupScope(): WorkGroupScope {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const query = new URLSearchParams(search);
  const requested = workGroupFrom(query);
  const { value, failure, loading, reading, refresh } = useAthenaRead({
    key: [LIST_WORK_GROUPS, 'scope', requested ?? null],
    read: (endpoint, signal) => findScopeGroup(endpoint, requested, signal),
  });
  const common = {
    requested,
    refresh,
    choose: (name: string) => void navigate(`${pathname}${withWorkGroup(query, name)}`),
  };
  if (failure !== undefined) return { ...common, state: 'failed', failure };
  if (value !== undefined) return { ...common, state: 'listed', group: value };
  // Before the engine's address is known nothing is in flight, and nothing was read either.
  if (loading || reading) return { ...common, state: 'resolving' };
  return { ...common, state: requested === undefined ? 'unchosen' : 'missing' };
}
