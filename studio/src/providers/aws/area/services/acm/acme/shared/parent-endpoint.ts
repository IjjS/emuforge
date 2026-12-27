import { useSearchParams } from 'react-router';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { ENDPOINT_OPERATIONS, listAcmeEndpoints, type EndpointRow } from '../endpoints/api';
import { useResourceRead } from '../../shared/queries';

/** The query member that carries the chosen endpoint's ARN on the lists and forms of its children. */
const PARENT_QUERY = 'endpoint';

/** An endpoint the emulator holds, as the list returned it. */
export type HeldEndpoint = EndpointRow & { arn: string };

export type ParentState =
  | { kind: 'none' }
  | { kind: 'loading'; arn: string }
  | { kind: 'held'; arn: string; endpoint: HeldEndpoint }
  | { kind: 'missing'; arn: string }
  | { kind: 'failed'; arn: string; failure: RequestFailure };

export interface ParentEndpoint {
  state: ParentState;
  /** Put another endpoint in the address, which the browser's history can take back. */
  choose: (arn: string) => void;
  /** Look for the chosen endpoint again. */
  refresh: () => void;
}

/** `path` with `arn` as its chosen endpoint. */
export function withParentEndpoint(path: string, arn: string): string {
  return `${path}?${PARENT_QUERY}=${encodeURIComponent(arn)}`;
}

export function heldEndpoints(rows: readonly EndpointRow[]): HeldEndpoint[] {
  return rows.flatMap((row) => (row.arn ? [{ ...row, arn: row.arn }] : []));
}

/** The held endpoint of exactly this ARN, looked for a page at a time and no further than the page that has it. */
async function findEndpoint(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<{ endpoint: HeldEndpoint | undefined }> {
  let token: string | undefined;
  do {
    const page = await listAcmeEndpoints(endpoint, token, signal);
    const match = heldEndpoints(page.items).find((held) => held.arn === arn);
    if (match !== undefined) return { endpoint: match };
    // A further page that comes back empty ends the list, whatever token it carries.
    token = token !== undefined && page.items.length === 0 ? undefined : page.next;
  } while (token !== undefined);
  return { endpoint: undefined };
}

/** The endpoint the address names, looked for among those the emulator holds before anything of it is shown. */
export function useParentEndpoint(engineOrigin: string | undefined): ParentEndpoint {
  const [search, setSearch] = useSearchParams();
  const arn = search.get(PARENT_QUERY) ?? '';
  const read = useResourceRead(engineOrigin, arn, ENDPOINT_OPERATIONS.list, findEndpoint, arn !== '');

  let state: ParentState;
  if (arn === '') state = { kind: 'none' };
  else if (read.failure !== undefined) state = { kind: 'failed', arn, failure: read.failure };
  else if (read.value === undefined) state = { kind: 'loading', arn };
  else if (read.value.endpoint === undefined) state = { kind: 'missing', arn };
  else state = { kind: 'held', arn, endpoint: read.value.endpoint };

  return {
    state,
    choose: (next) =>
      setSearch((current) => {
        const changed = new URLSearchParams(current);
        changed.set(PARENT_QUERY, next);
        return changed;
      }),
    refresh: read.refresh,
  };
}
