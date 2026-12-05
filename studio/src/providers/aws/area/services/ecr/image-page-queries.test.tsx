import type { ECRClient } from '@aws-sdk/client-ecr';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import {
  useImage,
  useManifest,
  useReferrers,
  useReplicationStatus,
  useScan,
  useSigningStatus,
} from './image-page-queries';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: object, options: { abortSignal: AbortSignal }) => Promise<object>>();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:abcd';
let client: QueryClient;

function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function useReads(repository: string | undefined, image: string | undefined) {
  return {
    image: useImage(endpoint, repository, image),
    manifest: useManifest(endpoint, repository, image),
    scan: useScan(endpoint, repository, image, undefined),
    referrers: useReferrers(endpoint, repository, image),
    signing: useSigningStatus(endpoint, repository, image),
    replication: useReplicationStatus(endpoint, repository, image),
  };
}

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
  client = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it('keys all reads by the address, plus the section and its paging parameters', async () => {
  send.mockResolvedValue({});
  renderHook(() => useReads(name, digest), { wrapper });
  renderHook(() => useScan(endpoint, name, digest, 'page-two'), { wrapper });

  await waitFor(() => expect(send).toHaveBeenCalledTimes(7));
  const keys = client
    .getQueryCache()
    .getAll()
    .map(({ queryKey }) => queryKey);
  const prefix = ['ecr', 'image', name, digest];
  expect(keys).toEqual(
    expect.arrayContaining([
      prefix,
      [...prefix, 'manifest'],
      [...prefix, 'scan', null],
      [...prefix, 'scan', 'page-two'],
      [...prefix, 'signing'],
      [...prefix, 'replication'],
    ]),
  );
  expect(keys).toHaveLength(7);
  expect(keys.find((key) => key[4] === 'referrers')?.slice(0, 6)).toEqual([...prefix, 'referrers', 25]);
});

it('reads an activating image again after a second and stops when active', async () => {
  vi.useFakeTimers();
  send
    .mockResolvedValueOnce({ imageDetails: [{ imageStatus: 'ACTIVATING' }] })
    .mockResolvedValue({ imageDetails: [{ imageStatus: 'ACTIVE' }] });
  const { result } = renderHook(() => useImage(endpoint, name, digest), { wrapper });
  await advance(999);
  expect(result.current.data).toMatchObject({ image: { imageStatus: { value: 'ACTIVATING' } } });
  expect(send).toHaveBeenCalledTimes(1);
  await advance(2);
  expect(result.current.data).toMatchObject({ image: { imageStatus: { value: 'ACTIVE' } } });
  expect(send).toHaveBeenCalledTimes(2);
  await advance(3000);
  expect(send).toHaveBeenCalledTimes(2);
});

it('pauses image reads while hidden and stops after unmount', async () => {
  vi.useFakeTimers();
  focusManager.setFocused(false);
  send.mockResolvedValue({ imageDetails: [{ imageStatus: 'ACTIVATING' }] });
  const { result, unmount } = renderHook(() => useImage(endpoint, name, digest), { wrapper });
  await advance(3000);
  expect(result.current.data).toMatchObject({ image: { imageStatus: { value: 'ACTIVATING' } } });
  expect(send).toHaveBeenCalledTimes(1);
  act(() => focusManager.setFocused(true));
  await advance(1001);
  expect(send).toHaveBeenCalledTimes(2);
  unmount();
  await advance(3000);
  expect(send).toHaveBeenCalledTimes(2);
});

it.each(['COMPLETE', 'FAILED'])('polls a running first scan page until %s', async (status) => {
  vi.useFakeTimers();
  send
    .mockResolvedValueOnce({ imageScanStatus: { status: 'PENDING' } })
    .mockResolvedValue({ imageScanStatus: { status } });
  const { result } = renderHook(() => useScan(endpoint, name, digest, undefined), { wrapper });
  await advance(999);
  expect(result.current.data).toMatchObject({ status: { value: 'PENDING' } });
  expect(send).toHaveBeenCalledTimes(1);
  await advance(2);
  expect(result.current.data).toMatchObject({ status: { value: status } });
  expect(send).toHaveBeenCalledTimes(2);
  await advance(3000);
  expect(send).toHaveBeenCalledTimes(2);
});

it('does not poll a scan page with a token even while running', async () => {
  vi.useFakeTimers();
  send.mockResolvedValue({ imageScanStatus: { status: 'IN_PROGRESS' } });
  const { result } = renderHook(() => useScan(endpoint, name, digest, 'page-two'), { wrapper });
  await advance(3000);
  expect(result.current.data).toMatchObject({ status: { value: 'IN_PROGRESS' } });
  expect(send).toHaveBeenCalledTimes(1);
});

it('reads the manifest, signing, replication and referrers once on mount', async () => {
  vi.useFakeTimers();
  send.mockResolvedValue({});
  const { result } = renderHook(
    () => ({
      manifest: useManifest(endpoint, name, digest),
      signing: useSigningStatus(endpoint, name, digest),
      replication: useReplicationStatus(endpoint, name, digest),
      referrers: useReferrers(endpoint, name, digest),
    }),
    { wrapper },
  );
  await advance(3000);
  expect(result.current.manifest.isSuccess).toBe(true);
  expect(result.current.signing.isSuccess).toBe(true);
  expect(result.current.replication.isSuccess).toBe(true);
  expect(result.current.referrers.items).toEqual([]);
  expect(send.mock.calls.map(([command]) => command.constructor.name).sort()).toEqual([
    'BatchGetImageCommand',
    'DescribeImageReplicationStatusCommand',
    'DescribeImageSigningStatusCommand',
    'ListImageReferrersCommand',
  ]);
});

it('aborts the earlier read and does not show its late answer after a change of digest', async () => {
  const nextDigest = 'sha256:ef';
  let resolveEarlier: (answer: object) => void = () => {};
  const earlier = new Promise<object>((resolve) => {
    resolveEarlier = resolve;
  });
  send.mockReturnValueOnce(earlier).mockResolvedValueOnce({ imageDetails: [{ imageDigest: nextDigest }] });
  const { result, rerender } = renderHook((address: string) => useImage(endpoint, name, address), {
    initialProps: digest,
    wrapper,
  });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const firstSignal = send.mock.calls[0]?.[1].abortSignal;
  rerender(nextDigest);
  await waitFor(() => expect(result.current.data).toMatchObject({ image: { imageDigest: nextDigest } }));
  expect(firstSignal?.aborted).toBe(true);

  await act(async () => resolveEarlier({ imageDetails: [{ imageDigest: digest }] }));
  expect(result.current.data).toMatchObject({ image: { imageDigest: nextDigest } });
});

it.each([
  [undefined, digest],
  [name, undefined],
  ['', digest],
  [name, ''],
  ['invalid name', digest],
  [name, 'malformed-digest'],
])('does not read with an incomplete or invalid address (%j, %j)', async (repository, image) => {
  vi.useFakeTimers();
  renderHook(() => useReads(repository, image), { wrapper });
  await advance(3000);
  expect(send).not.toHaveBeenCalled();
});
