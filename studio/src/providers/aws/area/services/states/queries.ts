import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { deleteStateMachine, listStateMachines, OPERATIONS, type StateMachineRow } from './machines-api';

// The TanStack Query hooks of the Step Functions screens (issue 86, design "The service's files"). Every read is a
// request of its own on every mount, "Refresh" and "Retry", under a key that begins with the service's key and the
// engine's address and holds every token; a delete invalidates every read of the service. The listing itself is the
// area's `useTokenListing`, which pages by the API's tokens.

/** The start of every key of the service's reads. */
export const STATES_KEY = ['aws', 'states'] as const;

/** S1: the state machines, a page of `ListStateMachines` at a time on its own tokens, in the emulator's order. */
export function useStateMachineListing(endpoint: string | undefined): TokenListing<StateMachineRow> {
  return useTokenListing<StateMachineRow>({
    key: [...STATES_KEY, 'state-machines'],
    endpoint,
    operation: OPERATIONS.listStateMachines,
    read: listStateMachines,
  });
}

/**
 * "Delete" of a state machine, from S1 or S3. On success the service's reads already out are cancelled, and the
 * service's reads are invalidated, so the list reads again: a read out before the delete may answer from before it,
 * and an invalidation does not start a read of a query that has no data yet while one is out. A failure rejects with
 * its `RequestError` and changes nothing that is read.
 */
export function useDeleteStateMachine(
  endpoint: string | undefined,
): (arn: string, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (arn: string, signal: AbortSignal) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      await deleteStateMachine(endpoint, arn, signal);
      await client.cancelQueries({ queryKey: STATES_KEY });
      void client.invalidateQueries({ queryKey: STATES_KEY });
    },
    [client, endpoint],
  );
}
