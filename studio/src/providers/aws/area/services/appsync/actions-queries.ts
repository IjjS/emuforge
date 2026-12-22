import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { TagRow } from '../../lib/tag-rows';
import { ACTION_OPERATIONS, deleteGraphqlApi, listTagsForResource, tagResource, untagResource } from './actions-api';
import { graphqlApiKey, graphqlApisKey, useFreshRead } from './queries';

const apiTagsKey = (arn: string | undefined) => ['aws', 'appsync', ACTION_OPERATIONS.listTags, arn] as const;

export function useApiTags(endpoint: string | undefined, arn: string | undefined) {
  return useFreshRead(apiTagsKey(arn), endpoint, arn, ACTION_OPERATIONS.listTags, listTagsForResource);
}

export type GraphqlApiAction =
  | { kind: 'delete' }
  | { kind: 'saveTag'; arn: string; tag: TagRow }
  | { kind: 'removeTag'; arn: string; key: string };

interface ActionRequest {
  action: GraphqlApiAction;
  endpoint: string;
  id: string;
  signal: AbortSignal;
}

export function useGraphqlApiAction() {
  const client = useQueryClient();
  const mutation = useMutation({
    retry: false,
    mutationFn: ({ action, endpoint, id, signal }: ActionRequest) => {
      switch (action.kind) {
        case 'delete':
          return deleteGraphqlApi(endpoint, id, signal);
        case 'saveTag':
          return tagResource(endpoint, action.arn, action.tag, signal);
        case 'removeTag':
          return untagResource(endpoint, action.arn, action.key, signal);
      }
    },
  });

  function invalidate(id: string, arn: string | undefined) {
    // The page changes read identities after acceptance, including when an older read was pending.
    void client.invalidateQueries({ queryKey: graphqlApisKey(), refetchType: 'none' });
    void client.invalidateQueries({ queryKey: graphqlApiKey(id), refetchType: 'none' });
    if (arn !== undefined) void client.invalidateQueries({ queryKey: apiTagsKey(arn), refetchType: 'none' });
  }

  return { run: mutation.mutateAsync, pending: mutation.isPending, invalidate };
}
