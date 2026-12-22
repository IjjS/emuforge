import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { TagRow } from '../../lib/tag-rows';
import { deleteCluster, rebootCluster, removeTag, saveTag } from './actions-api';
import { clusterKey, clustersKey, clusterTagsKey } from './queries';

export type ClusterAction =
  | { kind: 'reboot'; nodes: string[] }
  | { kind: 'delete' }
  | { kind: 'saveTag'; arn: string; tag: TagRow }
  | { kind: 'removeTag'; arn: string; key: string };

interface ActionRequest {
  action: ClusterAction;
  endpoint: string;
  id: string;
  signal: AbortSignal;
}

export function useClusterAction() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    retry: false,
    mutationFn: async ({ action, endpoint, id, signal }: ActionRequest) => {
      switch (action.kind) {
        case 'reboot':
          await rebootCluster(endpoint, id, action.nodes, signal);
          break;
        case 'delete':
          await deleteCluster(endpoint, id, signal);
          break;
        case 'saveTag':
          await saveTag(endpoint, action.arn, action.tag, signal);
          break;
        case 'removeTag':
          await removeTag(endpoint, action.arn, action.key, signal);
          break;
      }
    },
  });

  function invalidate(id: string, arn: string | undefined) {
    // The page starts new read identities on acceptance. Invalidation alone can reuse a pending query.
    void queryClient.invalidateQueries({ queryKey: clustersKey(), refetchType: 'none' });
    void queryClient.invalidateQueries({ queryKey: clusterKey(id), refetchType: 'none' });
    if (arn !== undefined) void queryClient.invalidateQueries({ queryKey: clusterTagsKey(arn), refetchType: 'none' });
  }

  return { run: mutation.mutateAsync, pending: mutation.isPending, invalidate };
}
