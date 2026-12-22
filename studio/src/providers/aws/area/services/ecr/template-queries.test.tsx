import { CreateRepositoryCreationTemplateCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { createTemplate } from './template-api';
import { invalidateTemplateQueries, useTemplate, useTemplatesListing } from './template-queries';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8308';
const otherEndpoint = 'http://127.0.0.1:8309';
const prefix = 'team/cache';
const nextPrefix = 'team/other';
const send = vi.fn();
const sendOther = vi.fn();
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function page(name: string, nextToken?: string) {
  return { repositoryCreationTemplates: [{ prefix: name }], nextToken };
}

function describeLater() {
  let finish: (answer: ReturnType<typeof page>) => void = () => {};
  const pending = new Promise<ReturnType<typeof page>>((resolve) => {
    finish = resolve;
  });
  return { pending, finish: (answer: ReturnType<typeof page>) => finish(answer) };
}

beforeEach(() => {
  send.mockReset();
  sendOther.mockReset();
  vi.mocked(createAwsClient).mockImplementation(
    (_class, options) => ({ send: options.endpoint === endpoint ? send : sendOther }) as unknown as ECRClient,
  );
  client = new QueryClient();
});

it('reads each list visit and cursor afresh and retires later cursors when Refresh replaces one', async () => {
  send
    .mockResolvedValueOnce(page('one', 'second'))
    .mockResolvedValueOnce(page('two', 'old-third'))
    .mockResolvedValueOnce(page('updated-two', 'new-third'))
    .mockResolvedValueOnce(page('three'))
    .mockResolvedValueOnce(page('updated-one', 'second'))
    .mockResolvedValueOnce(page('reopened-one'));
  const list = renderHook(() => useTemplatesListing(endpoint), { wrapper });
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'one' }]));

  act(() => list.result.current.goToPage(2));
  expect(list.result.current.items).toBeUndefined();
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'two' }]));
  act(() => list.result.current.refresh());
  expect(list.result.current.currentPage).toBe(2);
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'updated-two' }]));
  act(() => list.result.current.goToPage(3));
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'three' }]));
  expect(list.result.current.openEnd).toBe(false);

  act(() => list.result.current.goToPage(1));
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'updated-one' }]));
  list.unmount();
  const reopened = renderHook(() => useTemplatesListing(endpoint), { wrapper });
  await waitFor(() => expect(reopened.result.current.items).toEqual([{ prefix: 'reopened-one' }]));
  expect(send.mock.calls.map(([command]) => command.input)).toEqual([
    { maxResults: 25 },
    { maxResults: 25, nextToken: 'second' },
    { maxResults: 25, nextToken: 'second' },
    { maxResults: 25, nextToken: 'new-third' },
    { maxResults: 25 },
    { maxResults: 25 },
  ]);
});

it('drops older list rows and cursors after refresh and restarts pagination on each endpoint switch', async () => {
  const beforeRefresh = describeLater();
  const beforeSwitch = describeLater();
  send
    .mockResolvedValueOnce(page('first', 'second'))
    .mockReturnValueOnce(beforeRefresh.pending)
    .mockResolvedValueOnce(page('new-second', 'third'))
    .mockReturnValueOnce(beforeSwitch.pending)
    .mockResolvedValueOnce(page('fresh-first'));
  sendOther.mockResolvedValueOnce(page('other-first'));
  const list = renderHook(({ address }) => useTemplatesListing(address), {
    wrapper,
    initialProps: { address: endpoint },
  });

  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'first' }]));
  act(() => list.result.current.goToPage(2));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  act(() => list.result.current.refresh());
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'new-second' }]));
  expect(send.mock.calls[1]?.[1].abortSignal.aborted).toBe(true);
  await act(async () => beforeRefresh.finish(page('old-second', 'obsolete-third')));
  expect(list.result.current.items).toEqual([{ prefix: 'new-second' }]);

  act(() => list.result.current.goToPage(3));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(4));
  expect(send.mock.calls[3]?.[0].input).toEqual({ maxResults: 25, nextToken: 'third' });
  list.rerender({ address: otherEndpoint });
  expect(list.result.current).toMatchObject({ currentPage: 1, items: undefined });
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'other-first' }]));
  expect(send.mock.calls[3]?.[1].abortSignal.aborted).toBe(true);
  await act(async () => beforeSwitch.finish(page('old-third', 'obsolete-fourth')));
  expect(list.result.current).toMatchObject({ currentPage: 1, items: [{ prefix: 'other-first' }], openEnd: false });

  list.rerender({ address: endpoint });
  await waitFor(() => expect(list.result.current.items).toEqual([{ prefix: 'fresh-first' }]));
  expect(list.result.current.currentPage).toBe(1);
  expect(send.mock.calls[4]?.[0].input).toEqual({ maxResults: 25 });
  expect(sendOther.mock.calls[0]?.[0].input).toEqual({ maxResults: 25 });
});

it('keeps exact answers scoped to the current endpoint, prefix and visit', async () => {
  const oldExact = describeLater();
  const beforeSwitch = describeLater();
  const row = { prefix, description: 'freshly read' };
  send
    .mockReturnValueOnce(oldExact.pending)
    .mockResolvedValueOnce({ repositoryCreationTemplates: [row] })
    .mockReturnValueOnce(beforeSwitch.pending)
    .mockResolvedValueOnce(page(prefix));
  sendOther.mockResolvedValueOnce({
    repositoryCreationTemplates: [{ prefix: nextPrefix, description: 'on the other target' }],
  });
  const exact = renderHook(({ address, name }) => useTemplate(address, name), {
    wrapper,
    initialProps: { address: endpoint, name: 'team%2Fcache' },
  });

  expect(exact.result.current.kind).toBe('missing');
  expect(send).not.toHaveBeenCalled();
  exact.rerender({ address: endpoint, name: prefix });
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  act(() => exact.result.current.refresh());
  await waitFor(() => expect(exact.result.current).toMatchObject({ kind: 'found', template: row }));
  await act(async () => oldExact.finish(page('old-prefix')));
  expect(send.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  expect(exact.result.current).toMatchObject({ kind: 'found', template: row });

  exact.rerender({ address: endpoint, name: nextPrefix });
  expect(exact.result.current.kind).toBe('loading');
  await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
  exact.rerender({ address: otherEndpoint, name: nextPrefix });
  expect(exact.result.current.kind).toBe('loading');
  await waitFor(() => expect(exact.result.current).toMatchObject({ template: { description: 'on the other target' } }));
  await act(async () => beforeSwitch.finish(page(nextPrefix)));
  expect(send.mock.calls[2]?.[1].abortSignal.aborted).toBe(true);
  expect(exact.result.current).toMatchObject({ template: { description: 'on the other target' } });

  exact.unmount();
  const reopened = renderHook(() => useTemplate(endpoint, prefix), { wrapper });
  expect(reopened.result.current.kind).toBe('loading');
  await waitFor(() => expect(reopened.result.current).toMatchObject({ kind: 'found', template: { prefix } }));
  expect(send.mock.calls.map(([command]) => command.input)).toEqual([
    { prefixes: [prefix] },
    { prefixes: [prefix] },
    { prefixes: [nextPrefix] },
    { prefixes: [prefix] },
  ]);
  expect(sendOther.mock.calls[0]?.[0].input).toEqual({ prefixes: [nextPrefix] });
});

it('invalidates every list page on the target and only the returned exact identity after Create', async () => {
  const oldPage = describeLater();
  const oldExact = describeLater();
  const requested = `${prefix}/`;
  const created = { prefix, description: 'created' };
  send.mockImplementation((command) => {
    if (command instanceof CreateRepositoryCreationTemplateCommand) {
      return Promise.resolve({ repositoryCreationTemplate: created });
    }
    if (command.input.nextToken === 'second') return oldPage.pending;
    if (command.input.prefixes?.[0] === prefix) return oldExact.pending;
    if (command.input.prefixes?.[0] === requested) return Promise.resolve(page(prefix));
    return Promise.resolve(page('one', 'second'));
  });
  sendOther.mockResolvedValue(page(prefix));
  const { result } = renderHook(
    () => ({
      firstPage: useTemplatesListing(endpoint),
      secondPage: useTemplatesListing(endpoint),
      exact: useTemplate(endpoint, prefix),
      submittedPrefix: useTemplate(endpoint, requested),
      otherList: useTemplatesListing(otherEndpoint),
      otherExact: useTemplate(otherEndpoint, prefix),
    }),
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current.firstPage.items).toEqual([{ prefix: 'one' }]);
    expect(result.current.secondPage.items).toEqual([{ prefix: 'one' }]);
    expect(result.current.submittedPrefix.kind).toBe('missing');
    expect(result.current.otherExact.kind).toBe('found');
    expect(result.current.otherList.items).toEqual([{ prefix }]);
  });
  act(() => result.current.secondPage.goToPage(2));
  const pendingPage = () => send.mock.calls.find(([command]) => command.input.nextToken === 'second');
  const pendingExact = send.mock.calls.find(([command]) => command.input.prefixes?.[0] === prefix);
  await waitFor(() => expect(pendingPage()).toBeDefined());

  const stored = await createTemplate(endpoint, { prefix: requested, appliedFor: [] }, new AbortController().signal);
  await act(async () => invalidateTemplateQueries(client, endpoint, stored.prefix));
  expect(pendingPage()?.[1].abortSignal.aborted).toBe(true);
  expect(pendingExact?.[1].abortSignal.aborted).toBe(true);
  const queries = client.getQueryCache().getAll();
  const affected = queries.filter(({ queryKey: key }) => key.includes(endpoint) && !key.includes(requested));
  expect(affected).toHaveLength(3);
  expect(affected.every(({ state }) => state.isInvalidated)).toBe(true);
  const untouched = queries.filter((query) => !affected.includes(query));
  expect(untouched).toHaveLength(3);
  expect(untouched.every(({ state }) => !state.isInvalidated)).toBe(true);

  send
    .mockResolvedValueOnce({ repositoryCreationTemplates: [created] })
    .mockResolvedValueOnce({ repositoryCreationTemplates: [created] });
  const destination = renderHook(
    () => ({ list: useTemplatesListing(endpoint), exact: useTemplate(endpoint, prefix) }),
    { wrapper },
  );
  await waitFor(() => {
    expect(destination.result.current.list.items).toEqual([created]);
    expect(destination.result.current.exact).toMatchObject({ kind: 'found', template: created });
  });
  await act(async () => {
    oldPage.finish(page('old-page', 'old-third'));
    oldExact.finish(page('old-identity'));
  });
  expect(destination.result.current.list).toMatchObject({ items: [created], currentPage: 1, openEnd: false });
  expect(destination.result.current.exact).toMatchObject({ kind: 'found', template: created });
});
