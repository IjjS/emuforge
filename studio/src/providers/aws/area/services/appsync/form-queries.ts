import { useMutation, useQueryClient } from '@tanstack/react-query';

import { ACTION_OPERATIONS } from './actions-api';
import { createGraphqlApi, updateGraphqlApi } from './form-api';
import { createGraphqlApiInput, updateGraphqlApiInput, type AppSyncDraft } from './forms/draft';
import { graphqlApiKey, graphqlApisKey } from './queries';

export type ApiFormTarget = { mode: 'create' } | { mode: 'edit'; id: string; arn: string | undefined };

export function useSaveGraphqlApi() {
  const client = useQueryClient();
  const mutation = useMutation({
    retry: false,
    mutationFn: async ({
      target,
      endpoint,
      draft,
      signal,
    }: {
      target: ApiFormTarget;
      endpoint: string;
      draft: AppSyncDraft;
      signal: AbortSignal;
    }) => {
      if (target.mode === 'create') return createGraphqlApi(endpoint, createGraphqlApiInput(draft), signal);
      await updateGraphqlApi(endpoint, updateGraphqlApiInput(target.id, draft), signal);
      return target.id;
    },
  });

  function invalidate(id: string | undefined, arn: string | undefined) {
    // Destinations open their own reads instead of reusing a response started before acceptance.
    void client.invalidateQueries({ queryKey: graphqlApisKey(), refetchType: 'none' });
    if (id !== undefined) void client.invalidateQueries({ queryKey: graphqlApiKey(id), refetchType: 'none' });
    if (arn !== undefined) {
      void client.invalidateQueries({
        queryKey: ['aws', 'appsync', ACTION_OPERATIONS.listTags, arn],
        refetchType: 'none',
      });
    }
  }

  return { run: mutation.mutateAsync, pending: mutation.isPending, invalidate };
}
