import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { useImagesListing } from './image-queries';
import { listImages, type ImageChoice, type RepositoryImage } from './images-api';
import type { TokenPage } from '../../components/use-token-listing';

vi.mock('./images-api', async (original) => ({
  ...(await original<typeof import('./images-api')>()),
  listImages: vi.fn(),
}));

const read = vi.mocked(listImages);
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const tagged = { imageDigest: 'sha256:tagged', imageTags: ['tag'] };
const untagged = { imageDigest: 'sha256:untagged', imageTags: [] };
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  read.mockReset();
  client = new QueryClient();
});

it('keys by name, choice and size and ignores the earlier choice’s late page', async () => {
  let resolvePage: (page: TokenPage<RepositoryImage>) => void = () => {};
  const delayed = new Promise<TokenPage<RepositoryImage>>((resolve) => {
    resolvePage = resolve;
  });
  read
    .mockResolvedValueOnce({ items: [tagged], next: 'second' })
    .mockReturnValueOnce(delayed)
    .mockResolvedValueOnce({ items: [untagged] });
  const { result, rerender } = renderHook(
    ({ choice }: { choice: ImageChoice }) => useImagesListing(endpoint, name, choice),
    {
      wrapper,
      initialProps: { choice: 'all' },
    },
  );
  await waitFor(() => expect(result.current.items).toEqual([tagged]));
  expect(client.getQueryCache().getAll()[0]?.queryKey).toEqual(expect.arrayContaining([name, 'all', 25]));

  act(() => result.current.goToPage(2));
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(endpoint, name, 'all', 'second', expect.any(AbortSignal)));
  rerender({ choice: 'untagged' });
  await waitFor(() => expect(result.current.items).toEqual([untagged]));
  expect(read).toHaveBeenLastCalledWith(endpoint, name, 'untagged', undefined, expect.any(AbortSignal));
  expect(result.current.currentPage).toBe(1);
  expect(
    client
      .getQueryCache()
      .getAll()
      .some(({ queryKey }) => queryKey.includes('untagged')),
  ).toBe(true);

  await act(async () => resolvePage({ items: [tagged], next: 'third' }));
  expect(result.current.items).toEqual([untagged]);
  expect(result.current.currentPage).toBe(1);
  expect(result.current.openEnd).toBe(false);
});

it('waits until the repository is found', async () => {
  read.mockResolvedValueOnce({ items: [tagged] });
  const { result, rerender } = renderHook(
    ({ found }: { found: string | undefined }) => useImagesListing(endpoint, found, 'all'),
    {
      wrapper,
      initialProps: { found: undefined as string | undefined },
    },
  );
  expect(read).not.toHaveBeenCalled();
  expect(result.current.loading).toBe(false);
  rerender({ found: name });
  await waitFor(() => expect(result.current.items).toEqual([tagged]));
  expect(read).toHaveBeenCalledExactlyOnceWith(endpoint, name, 'all', undefined, expect.any(AbortSignal));
});
