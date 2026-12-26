import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import type { AreaConnection } from '../../components/emulator-line';
import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { unavailableRead, type UnavailableRead } from './components/ec2-read-unavailable';
import { EC2_KEYS, type Ec2Read } from './queries';
import {
  getDefaultTemplateVersion,
  launchFromTemplate,
  TEMPLATE_VERSION_OPERATION,
  type DefaultTemplateVersion,
} from './template-launch-api';
import { TEMPLATE_KEYS } from './template-list-queries';

let visits = 0;

/**
 * The default version of the template `id`; nothing is read without one. It has a value only while that value is
 * current: another template, a refresh or an invalidation clears it until the new answer arrives. Once the emulator
 * answers 501 nothing asks for the operation again, for this template or another, until a lost connection is back.
 */
export function useDefaultTemplateVersion(
  { engineOrigin: endpoint, result }: AreaConnection,
  id: string | undefined,
): Ec2Read<DefaultTemplateVersion> {
  const [visit] = useState(() => (visits += 1));
  const [generation, setGeneration] = useState(0);
  const [held, setHeld] = useState<{ endpoint: string | undefined; failure: UnavailableRead }>();
  // Kept from the previous render, as React's own pattern for it, so the change is acted on once.
  const down = result !== undefined && result.kind !== 'connected';
  const [wasDown, setWasDown] = useState(down);
  if (down !== wasDown) {
    setWasDown(down);
    if (!down && held !== undefined) {
      setHeld(undefined);
      setGeneration(generation + 1);
    }
  }
  const unavailable = held?.endpoint === endpoint ? held?.failure : undefined;
  const query = useQuery({
    queryKey: [...TEMPLATE_KEYS.defaultVersion(id), endpoint, visit, generation],
    queryFn: ({ signal }) =>
      endpoint === undefined || id === undefined ? noEndpoint() : getDefaultTemplateVersion(endpoint, id, signal),
    enabled: endpoint !== undefined && id !== undefined && unavailable === undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    // A read started by focusing the window would hold the launch button under the press that focused it.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const settled = !query.isFetching;
  const failure = settled && query.isError ? failureOf(query.error, TEMPLATE_VERSION_OPERATION) : undefined;
  const lacking = unavailableRead(failure);
  if (lacking !== undefined && unavailable === undefined) setHeld({ endpoint, failure: lacking });
  const refresh = useCallback(() => {
    setGeneration((current) => current + 1);
  }, []);
  if (unavailable !== undefined) {
    return { value: undefined, failure: id === undefined ? undefined : unavailable, loading: false, refresh };
  }
  return {
    value: settled && !query.isError ? query.data : undefined,
    failure,
    loading: id !== undefined && (endpoint === undefined || !settled),
    refresh,
  };
}

/** Launches from the template `id`, reads the instance lists again and answers the new instance's ID. */
export function useLaunchFromTemplate(
  endpoint: string | undefined,
): (id: string, signal: AbortSignal) => Promise<string> {
  const client = useQueryClient();
  return useCallback(
    async (id, signal) => {
      const instanceId = await launchFromTemplate(endpoint ?? noEndpoint(), id, signal);
      const lists = { queryKey: EC2_KEYS.instances() };
      await client.cancelQueries(lists);
      void client.invalidateQueries(lists);
      return instanceId;
    },
    [endpoint, client],
  );
}
