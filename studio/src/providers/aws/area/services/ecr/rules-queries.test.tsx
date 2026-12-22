import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { assert, beforeEach, expect, it, vi } from 'vitest';

import { listRules, readRule, type RuleRead } from './rules-api';
import { invalidateRuleQueries, useRule, useRulesListing } from './rules-queries';

vi.mock('./rules-api', async (original) => ({
  ...(await original<typeof import('./rules-api')>()),
  listRules: vi.fn(),
  readRule: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8306';
const nextEndpoint = 'http://127.0.0.1:8307';
const prefix = 'team/cache/';
const nextPrefix = 'elsewhere';
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function found(ecrRepositoryPrefix: string, upstreamRegistryUrl = 'quay.io'): RuleRead {
  return { kind: 'found', rule: { ecrRepositoryPrefix, upstreamRegistryUrl } };
}

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient();
});

it('rereads the correct page tokens, drops the old page on movement, and refreshes from page one', async () => {
  const first = { items: [{ ecrRepositoryPrefix: prefix }], next: 'page-two' };
  const second = { items: [{ ecrRepositoryPrefix: 'other' }], next: 'page-three' };
  const restarted = { items: [{ ecrRepositoryPrefix: 'new' }] };
  vi.mocked(listRules)
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce(restarted)
    .mockResolvedValueOnce({ items: [] });
  const { result, rerender } = renderHook(({ address }) => useRulesListing(address), {
    wrapper,
    initialProps: { address: endpoint },
  });

  await waitFor(() => expect(result.current.items).toEqual(first.items));
  act(() => result.current.goToPage(2));
  expect(result.current.items).toBeUndefined();
  await waitFor(() => expect(result.current.items).toEqual(second.items));
  expect(result.current.currentPage).toBe(2);
  act(() => result.current.goToPage(1));
  expect(result.current.items).toBeUndefined();
  await waitFor(() => expect(result.current.items).toEqual(first.items));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual(second.items));
  act(() => result.current.refresh());
  expect(result.current).toMatchObject({ items: undefined, currentPage: 1, pagesCount: 1 });
  await waitFor(() => expect(result.current.items).toEqual(restarted.items));
  rerender({ address: nextEndpoint });
  expect(result.current).toMatchObject({ items: undefined, currentPage: 1, pagesCount: 1 });
  await waitFor(() => expect(result.current.items).toEqual([]));
  expect(vi.mocked(listRules).mock.calls.map(([address, token]) => [address, token])).toEqual([
    [endpoint, undefined],
    [endpoint, 'page-two'],
    [endpoint, undefined],
    [endpoint, 'page-two'],
    [endpoint, undefined],
    [nextEndpoint, undefined],
  ]);
});

it('reads a prefix afresh after reopening and ignores a pending answer for the previous prefix', async () => {
  const first = found(prefix);
  const next = found(nextPrefix);
  let finishReopenedRead: (answer: RuleRead) => void = () => {};
  const reopened = new Promise<RuleRead>((resolve) => {
    finishReopenedRead = resolve;
  });
  vi.mocked(readRule).mockResolvedValueOnce(first).mockReturnValueOnce(reopened).mockResolvedValueOnce(next);

  const { result, rerender } = renderHook<{ data: RuleRead | undefined }, { selected?: string }>(
    ({ selected }) => useRule(endpoint, selected),
    { wrapper, initialProps: {} },
  );

  expect(readRule).not.toHaveBeenCalled();
  rerender({ selected: prefix });
  await waitFor(() => expect(result.current.data).toEqual(first));
  rerender({});
  expect(result.current.data).toBeUndefined();
  rerender({ selected: prefix });
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(readRule).toHaveBeenCalledTimes(2));
  const reopenedSignal = vi.mocked(readRule).mock.calls[1]?.[2];

  rerender({ selected: nextPrefix });
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toEqual(next));
  expect(reopenedSignal?.aborted).toBe(true);
  await act(async () => {
    finishReopenedRead(found(prefix, 'old.quay.io'));
    await reopened;
  });
  expect(result.current.data).toEqual(next);
  expect(vi.mocked(readRule).mock.calls.map(([, name]) => name)).toEqual([prefix, prefix, nextPrefix]);
});

it('invalidates the list and matching exact read without an intervening fetch', async () => {
  vi.mocked(listRules).mockResolvedValue({ items: [{ ecrRepositoryPrefix: prefix }] });
  vi.mocked(readRule).mockImplementation(async (_, name) => found(name));
  const { result } = renderHook(
    () => ({
      listing: useRulesListing(endpoint),
      exact: useRule(endpoint, prefix),
      other: useRule(endpoint, nextPrefix),
      otherTarget: useRulesListing(nextEndpoint),
    }),
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current.listing.items).toBeDefined();
    expect(result.current.exact.data).toEqual(found(prefix));
    expect(result.current.other.data).toEqual(found(nextPrefix));
    expect(result.current.otherTarget.items).toBeDefined();
  });
  const readKey = client
    .getQueryCache()
    .getAll()
    .find(({ queryKey }) => queryKey.includes(prefix))?.queryKey;
  const listReadKey = client
    .getQueryCache()
    .getAll()
    .find(({ queryKey }) => queryKey.includes('list') && queryKey.includes(endpoint))?.queryKey;
  assert.isDefined(readKey, 'The selected rule has an exact read.');
  assert.isDefined(listReadKey, 'The current endpoint has a rules listing.');
  const unrelated = client
    .getQueryCache()
    .getAll()
    .filter(({ queryKey }) => queryKey !== readKey && queryKey !== listReadKey);
  expect(unrelated).toHaveLength(2);

  vi.mocked(listRules).mockReturnValueOnce(new Promise(() => {}));
  vi.mocked(readRule).mockReturnValueOnce(new Promise(() => {}));
  act(() => {
    void result.current.exact.refetch();
    void client.refetchQueries({ queryKey: listReadKey });
  });
  await waitFor(() => {
    expect(listRules).toHaveBeenCalledTimes(3);
    expect(readRule).toHaveBeenCalledTimes(3);
  });
  const listSignal = vi.mocked(listRules).mock.calls[2]?.[2];
  const exactSignal = vi.mocked(readRule).mock.calls[2]?.[2];

  await act(async () => invalidateRuleQueries(client, endpoint, prefix));
  expect(listSignal?.aborted).toBe(true);
  expect(exactSignal?.aborted).toBe(true);
  expect(listRules).toHaveBeenCalledTimes(3);
  expect(readRule).toHaveBeenCalledTimes(3);
  expect(client.getQueryState(readKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(listReadKey)?.isInvalidated).toBe(true);
  expect(unrelated.map(({ state }) => state.isInvalidated)).toEqual([false, false]);
});
