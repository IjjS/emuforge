import { type ECRClient } from '@aws-sdk/client-ecr';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import {
  useDeleteLifecyclePolicy,
  useDeleteRepositoryPolicy,
  useLifecyclePolicy,
  useLifecyclePreview,
  usePutLifecyclePolicy,
  useRepositoryPolicy,
  useSetRepositoryPolicy,
  useStartLifecyclePolicyPreview,
} from './policy-queries';
import { ECR_KEYS } from './queries';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: object) => Promise<object>>();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const text = '{"rules":[]}';

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

afterEach(() => vi.useRealTimers());

function wrapper() {
  const client = new QueryClient();
  return function Wrapper({ children }: PropsWithChildren) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it('keys the policy, lifecycle policy and preview by their request identity', () => {
  expect(ECR_KEYS.repositoryPolicy(endpoint, name)).toEqual(['ecr', 'repository-policy', endpoint, name]);
  expect(ECR_KEYS.lifecyclePolicy(endpoint, name)).toEqual(['ecr', 'lifecycle-policy', endpoint, name]);
  expect(ECR_KEYS.lifecyclePreview(endpoint, name, 0, 'all', undefined)).toEqual([
    'ecr',
    'lifecycle-preview',
    endpoint,
    name,
    0,
    'all',
    undefined,
  ]);
  const keys = [
    ECR_KEYS.lifecyclePreview(endpoint, name, 0, 'all', undefined),
    ECR_KEYS.lifecyclePreview(endpoint, name, 1, 'all', undefined),
    ECR_KEYS.lifecyclePreview(endpoint, name, 0, 'tagged', undefined),
    ECR_KEYS.lifecyclePreview(endpoint, name, 0, 'all', 'second'),
    ECR_KEYS.lifecyclePreview(endpoint, name, 0, 'all', 'third'),
  ];
  expect(new Set(keys.map((key) => JSON.stringify(key))).size).toBe(keys.length);
});

it('reads a running preview each second and stops when it completes', async () => {
  vi.useFakeTimers();
  send.mockResolvedValueOnce({ status: 'IN_PROGRESS' }).mockResolvedValue({ status: 'COMPLETE' });
  const { result } = renderHook(() => useLifecyclePreview(endpoint, name, 0, 'all', undefined), { wrapper: wrapper() });
  await advance(999);
  expect(result.current.data).toMatchObject({ status: { value: 'IN_PROGRESS' } });
  expect(send).toHaveBeenCalledTimes(1);
  await advance(2);
  expect(result.current.data).toMatchObject({ status: { value: 'COMPLETE' } });
  expect(send).toHaveBeenCalledTimes(2);
  await advance(3000);
  expect(send).toHaveBeenCalledTimes(2);
});

it('stops reading when the running preview is unmounted', async () => {
  vi.useFakeTimers();
  send.mockResolvedValue({ status: 'IN_PROGRESS' });
  const { result, unmount } = renderHook(() => useLifecyclePreview(endpoint, name, 0, 'all', undefined), {
    wrapper: wrapper(),
  });
  await advance(2);
  expect(result.current.data).toMatchObject({ status: { value: 'IN_PROGRESS' } });
  unmount();
  await advance(3000);
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  ['set repository policy', 'SetRepositoryPolicyCommand', 'GetRepositoryPolicyCommand'],
  ['delete repository policy', 'DeleteRepositoryPolicyCommand', 'GetRepositoryPolicyCommand'],
  ['put lifecycle policy', 'PutLifecyclePolicyCommand', 'GetLifecyclePolicyCommand'],
  ['delete lifecycle policy', 'DeleteLifecyclePolicyCommand', 'GetLifecyclePolicyCommand'],
  ['start preview', 'StartLifecyclePolicyPreviewCommand', undefined],
] as const)('%s re-reads only its policy when appropriate', async (action, mutationName, readName) => {
  send.mockResolvedValue({ policyText: text, lifecyclePolicyText: text, status: 'COMPLETE' });
  const { result } = renderHook(
    () => {
      const repository = useRepositoryPolicy(endpoint, name);
      const lifecycle = useLifecyclePolicy(endpoint, name);
      const preview = useLifecyclePreview(endpoint, name, 0, 'all', undefined);
      const setRepository = useSetRepositoryPolicy(endpoint, name);
      const deleteRepository = useDeleteRepositoryPolicy(endpoint, name);
      const putLifecycle = usePutLifecyclePolicy(endpoint, name);
      const deleteLifecycle = useDeleteLifecyclePolicy(endpoint, name);
      const start = useStartLifecyclePolicyPreview(endpoint, name);
      return {
        loaded: repository.isSuccess && lifecycle.isSuccess && preview.isSuccess,
        mutate: {
          'set repository policy': () => setRepository.mutateAsync({ text, force: false }),
          'delete repository policy': () => deleteRepository.mutateAsync(),
          'put lifecycle policy': () => putLifecycle.mutateAsync(text),
          'delete lifecycle policy': () => deleteLifecycle.mutateAsync(),
          'start preview': () => start.mutateAsync(undefined),
        }[action],
      };
    },
    { wrapper: wrapper() },
  );

  await waitFor(() => expect(result.current.loaded).toBe(true));
  send.mockClear();
  await act(async () => {
    await result.current.mutate();
  });
  expect(send.mock.calls.map(([command]) => command.constructor.name)).toEqual(
    readName === undefined ? [mutationName] : [mutationName, readName],
  );
});
