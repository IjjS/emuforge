import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { noEndpoint, usePageSignal } from '../../components/use-token-listing';
import type { ImageChoice } from './images-api';
import {
  deleteLifecyclePolicy,
  putLifecyclePolicy,
  readLifecyclePolicy,
  startLifecyclePolicyPreview,
} from './lifecycle-api';
import { isRepositoryName } from './paths';
import { deleteRepositoryPolicy, readRepositoryPolicy, setRepositoryPolicy } from './policy-api';
import { isPreviewRunning, readLifecyclePolicyPreview } from './preview-api';
import { ECR_KEYS } from './queries';

const READ_OPTIONS = { refetchOnMount: 'always', gcTime: 0, retry: false } as const;

export function useRepositoryPolicy(endpoint: string | undefined, name: string) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: ECR_KEYS.repositoryPolicy(endpoint, name),
    queryFn: ({ signal }) => readRepositoryPolicy(endpoint ?? noEndpoint(), name, signal),
    enabled: endpoint !== undefined && isRepositoryName(name),
  });
}

export function useLifecyclePolicy(endpoint: string | undefined, name: string) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: ECR_KEYS.lifecyclePolicy(endpoint, name),
    queryFn: ({ signal }) => readLifecyclePolicy(endpoint ?? noEndpoint(), name, signal),
    enabled: endpoint !== undefined && isRepositoryName(name),
  });
}

export function useLifecyclePreview(
  endpoint: string | undefined,
  name: string,
  started: number,
  choice: ImageChoice,
  token: string | undefined,
) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: ECR_KEYS.lifecyclePreview(endpoint, name, started, choice, token),
    queryFn: ({ signal }) => readLifecyclePolicyPreview(endpoint ?? noEndpoint(), name, { choice, token }, signal),
    enabled: endpoint !== undefined && isRepositoryName(name),
    refetchInterval: ({ state }) =>
      state.status === 'success' && state.data?.kind === 'preview' && isPreviewRunning(state.data.status)
        ? 1000
        : false,
    refetchIntervalInBackground: true,
  });
}

export function useSetRepositoryPolicy(endpoint: string | undefined, name: string) {
  const client = useQueryClient();
  const signal = usePageSignal();
  return useMutation({
    mutationFn: ({ text, force }: { text: string; force: boolean }) =>
      setRepositoryPolicy(endpoint ?? noEndpoint(), name, text, force, signal()),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ECR_KEYS.repositoryPolicy(endpoint, name) });
    },
  });
}

export function useDeleteRepositoryPolicy(endpoint: string | undefined, name: string) {
  const client = useQueryClient();
  const signal = usePageSignal();
  return useMutation({
    mutationFn: () => deleteRepositoryPolicy(endpoint ?? noEndpoint(), name, signal()),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ECR_KEYS.repositoryPolicy(endpoint, name) });
    },
  });
}

export function usePutLifecyclePolicy(endpoint: string | undefined, name: string) {
  const client = useQueryClient();
  const signal = usePageSignal();
  return useMutation({
    mutationFn: (text: string) => putLifecyclePolicy(endpoint ?? noEndpoint(), name, text, signal()),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ECR_KEYS.lifecyclePolicy(endpoint, name) });
    },
  });
}

export function useDeleteLifecyclePolicy(endpoint: string | undefined, name: string) {
  const client = useQueryClient();
  const signal = usePageSignal();
  return useMutation({
    mutationFn: () => deleteLifecyclePolicy(endpoint ?? noEndpoint(), name, signal()),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ECR_KEYS.lifecyclePolicy(endpoint, name) });
    },
  });
}

export function useStartLifecyclePolicyPreview(endpoint: string | undefined, name: string) {
  const signal = usePageSignal();
  return useMutation({
    mutationFn: (text: string | undefined) =>
      startLifecyclePolicyPreview(endpoint ?? noEndpoint(), name, text, signal()),
  });
}
