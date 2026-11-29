import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { describeUserPool, type PoolRead } from './pool-api';
import { poolReadKey, usePool } from './use-pool';

vi.mock('./pool-api', async (load) => ({
  ...(await load<typeof import('./pool-api')>()),
  describeUserPool: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8421';
const ID = 'us-east-1_abc123';
const read = vi.mocked(describeUserPool);
const found: PoolRead = {
  kind: 'found',
  pool: {
    id: ID,
    passwordPolicy: {},
    usernameAttributes: [],
    aliasAttributes: [],
    autoVerifiedAttributes: [],
    tags: {},
    schema: [],
  },
};
let client: QueryClient;

beforeEach(() => {
  read.mockReset().mockResolvedValue(found);
  client = new QueryClient();
});

afterEach(() => client.clear());

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('is keyed by the endpoint and the id, under the key a change of the pool invalidates', () => {
  expect(poolReadKey(ENDPOINT, ID)).toEqual(['cognito', 'user-pool', ID, ENDPOINT]);
});

it('sends nothing until the engine address is known, then reads the pool with it and the id', async () => {
  const { result, rerender } = renderHook(({ endpoint }) => usePool(endpoint, ID), {
    wrapper,
    initialProps: { endpoint: undefined as string | undefined },
  });
  expect(result.current.loading).toBe(true);
  expect(read).not.toHaveBeenCalled();
  rerender({ endpoint: ENDPOINT });
  await waitFor(() => expect(result.current.read).toEqual(found));
  expect(read).toHaveBeenCalledExactlyOnceWith(ENDPOINT, ID, expect.any(AbortSignal));
  expect(result.current.loading).toBe(false);
});

it('reads the pool again from the emulator each time a page below it is opened', async () => {
  const first = renderHook(() => usePool(ENDPOINT, ID), { wrapper });
  await waitFor(() => expect(first.result.current.read).toEqual(found));
  first.unmount();
  const second = renderHook(() => usePool(ENDPOINT, ID), { wrapper });
  expect(second.result.current.loading).toBe(true);
  expect(second.result.current.read).toBeUndefined();
  await waitFor(() => expect(second.result.current.read).toEqual(found));
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads again on "refresh", and shows a refusal as the failure of the read', async () => {
  const { result } = renderHook(() => usePool(ENDPOINT, ID), { wrapper });
  await waitFor(() => expect(result.current.read).toEqual(found));
  read.mockRejectedValue(
    new RequestError({ kind: 'other', operation: 'DescribeUserPool', code: 'InternalErrorException', message: 'no' }),
  );
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.failure).toMatchObject({ kind: 'other', code: 'InternalErrorException' }));
  expect(result.current.read).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads an id that is not of the form of an id as not found and sends nothing', () => {
  const { result } = renderHook(() => usePool(ENDPOINT, 'create'), { wrapper });
  expect(result.current.read).toEqual({ kind: 'not-found' });
  expect(result.current.loading).toBe(false);
  expect(read).not.toHaveBeenCalled();
});
