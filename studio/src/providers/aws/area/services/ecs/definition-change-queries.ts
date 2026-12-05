import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { DEFINITION_OPERATIONS } from './definition-api';
import { deleteRevisions, deregisterRevision, type DeleteOutcome } from './definition-change-api';
import { DEFINITION_CHOICE_KEYS } from './definition-choices';
import { ECS_KEYS } from './queries';
import { fromRevisionOf } from './register-queries';

export interface DeregisterOutcome {
  deregistered: string[];
  failures: { value: string; failure: RequestFailure }[];
}

function invalidateRevisions(client: QueryClient, values: readonly string[]): void {
  if (values.length === 0) return;
  const families = new Set<string>();

  void client.invalidateQueries({ queryKey: ECS_KEYS.families() });
  for (const value of new Set(values)) {
    const target = fromRevisionOf(value);
    if (target === undefined) continue;
    families.add(target.family);
    void client.invalidateQueries({ queryKey: ECS_KEYS.revision(target.family, target.revision) });
  }
  for (const family of families) {
    void client.invalidateQueries({ queryKey: ECS_KEYS.familyRevisions(family) });
  }
  void client.invalidateQueries({ queryKey: DEFINITION_CHOICE_KEYS.families });
  void client.invalidateQueries({ queryKey: DEFINITION_CHOICE_KEYS.revisions });
}

export function useDeregisterRevisions(
  endpoint: string | undefined,
): (values: readonly string[], signal: AbortSignal) => Promise<DeregisterOutcome> {
  const client = useQueryClient();
  return useCallback(
    async (values, signal) => {
      const outcome: DeregisterOutcome = { deregistered: [], failures: [] };
      const operation = DEFINITION_OPERATIONS.deregisterTaskDefinition;
      for (const value of values) {
        if (signal.aborted) break;
        try {
          if (endpoint === undefined) noEndpoint();
          const target = fromRevisionOf(value);
          if (target === undefined) throw new Error(`Invalid task definition revision: ${value}`);
          await deregisterRevision(endpoint, target.family, target.revision, signal);
          outcome.deregistered.push(value);
        } catch (error) {
          if (signal.aborted) break;
          outcome.failures.push({ value, failure: failureOf(error, operation) });
        }
      }
      invalidateRevisions(client, outcome.deregistered);
      return outcome;
    },
    [client, endpoint],
  );
}

export function useDeleteRevisions(
  endpoint: string | undefined,
): (values: readonly string[], signal: AbortSignal) => Promise<DeleteOutcome> {
  const client = useQueryClient();
  return useCallback(
    async (values, signal) => {
      if (endpoint === undefined) noEndpoint();
      const outcome = await deleteRevisions(endpoint, values, signal);
      invalidateRevisions(client, outcome.deleted);
      return outcome;
    },
    [client, endpoint],
  );
}
