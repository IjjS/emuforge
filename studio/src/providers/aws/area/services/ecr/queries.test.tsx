import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { useRepositoriesListing, useRepository, useRepositoryTags } from './queries';
import { listRepositories, listRepositoryTags, readRepository } from './repositories-api';

vi.mock('./repositories-api', async (original) => ({
  ...(await original<typeof import('./repositories-api')>()),
  listRepositories: vi.fn(),
  readRepository: vi.fn(),
  listRepositoryTags: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8306';
const name = 'team/app';
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const repository = { repositoryName: name, repositoryArn: arn };
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient();
});

it('includes the page size in the key and rereads by token on next, previous and refresh', async () => {
  const first = { items: [repository], next: 'second' };
  const second = { items: [{ repositoryName: 'other' }], next: 'third' };
  const third = { items: [{ repositoryName: 'last' }] };
  vi.mocked(listRepositories)
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce(third)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce(second);
  const { result } = renderHook(() => useRepositoriesListing(endpoint), { wrapper });

  await waitFor(() => expect(result.current.items).toEqual(first.items));
  expect(
    client
      .getQueryCache()
      .getAll()
      .map(({ queryKey }) => queryKey),
  ).toEqual([expect.arrayContaining([25])]);
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual(second.items));
  act(() => result.current.goToPage(3));
  await waitFor(() => expect(result.current.items).toEqual(third.items));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual(second.items));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.items).toEqual(second.items));
  expect(result.current.currentPage).toBe(2);
  expect(vi.mocked(listRepositories).mock.calls.map(([, token]) => token)).toEqual([
    undefined,
    'second',
    'third',
    'second',
    'second',
  ]);
});

it('starts a detail read only for a valid repository name and keys the result by that name', async () => {
  const found = { kind: 'found', repository } as const;
  vi.mocked(readRepository).mockResolvedValue(found);
  const { result, rerender } = renderHook(({ requested }) => useRepository(endpoint, requested), {
    wrapper,
    initialProps: { requested: 'UPPER' },
  });

  expect(readRepository).not.toHaveBeenCalled();
  rerender({ requested: name });
  await waitFor(() => expect(result.current.data).toEqual(found));
  expect(readRepository).toHaveBeenCalledExactlyOnceWith(endpoint, name, expect.any(AbortSignal));
  expect(
    client
      .getQueryCache()
      .getAll()
      .find((entry) => entry.state.data === result.current.data)?.queryKey,
  ).toContain(name);
});

it('starts a tag read only after the detail supplies an ARN and keys the result by that ARN', async () => {
  const tags = [{ Key: 'source', Value: 'test' }];
  vi.mocked(listRepositoryTags).mockResolvedValue(tags);
  vi.mocked(readRepository).mockResolvedValue({ kind: 'found', repository });
  const { result } = renderHook(
    () => {
      const detail = useRepository(endpoint, name).data;
      return useRepositoryTags(endpoint, detail?.kind === 'found' ? detail.repository.repositoryArn : undefined);
    },
    { wrapper },
  );
  expect(listRepositoryTags).not.toHaveBeenCalled();
  await waitFor(() => expect(result.current.data).toEqual(tags));
  expect(listRepositoryTags).toHaveBeenCalledExactlyOnceWith(endpoint, arn, expect.any(AbortSignal));
  expect(
    client
      .getQueryCache()
      .getAll()
      .find((entry) => entry.state.data === result.current.data)?.queryKey,
  ).toContain(arn);
});
