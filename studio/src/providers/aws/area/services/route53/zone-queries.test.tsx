import { ListResourceRecordSetsCommand, ListTagsForResourceCommand, Route53Client } from '@aws-sdk/client-route-53';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useRecordListing, useZoneTags } from './zone-queries';

const endpoint = 'http://127.0.0.1:8318';
type Command = ListResourceRecordSetsCommand | ListTagsForResourceCommand;
const send = vi.fn<(command: Command) => Promise<unknown>>();
let client: QueryClient;

beforeEach(() => {
  send.mockReset();
  vi.spyOn(
    Route53Client.prototype as { send: (...args: Parameters<typeof send>) => ReturnType<typeof send> },
    'send',
  ).mockImplementation(send);
  client = new QueryClient();
});
afterEach(() => {
  client.clear();
  vi.restoreAllMocks();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function page(Name: string) {
  return { ResourceRecordSets: [{ Name, Type: 'A', TTL: 300, ResourceRecords: [{ Value: '192.0.2.1' }] }] };
}

it('advances and refreshes by the cursor, and starts a new listing for a different ID', async () => {
  send
    .mockResolvedValueOnce({
      ...page('a.test.'),
      IsTruncated: true,
      NextRecordName: 'b.test.',
      NextRecordType: 'A',
      NextRecordIdentifier: 'edge',
    })
    .mockResolvedValueOnce(page('b.test.'))
    .mockResolvedValueOnce(page('c.test.'))
    .mockResolvedValueOnce(page('other.test.'));
  const { result, rerender } = renderHook(({ id }) => useRecordListing(endpoint, id), {
    wrapper,
    initialProps: { id: 'Z1' },
  });

  await waitFor(() => expect(result.current.items?.[0]?.name).toBe('a.test.'));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items?.[0]?.name).toBe('b.test.'));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.items?.[0]?.name).toBe('c.test.'));
  expect(result.current.currentPage).toBe(2);
  rerender({ id: 'Z2' });
  await waitFor(() => expect(result.current.items?.[0]?.name).toBe('other.test.'));
  expect(result.current.currentPage).toBe(1);

  const cursor = { StartRecordName: 'b.test.', StartRecordType: 'A', StartRecordIdentifier: 'edge' };
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { HostedZoneId: 'Z1', MaxItems: 100 },
    { HostedZoneId: 'Z1', MaxItems: 100, ...cursor },
    { HostedZoneId: 'Z1', MaxItems: 100, ...cursor },
    { HostedZoneId: 'Z2', MaxItems: 100 },
  ]);
});

it('keys tags by zone ID and returns the refreshed read or its failure', async () => {
  send
    .mockResolvedValueOnce({ ResourceTagSet: { Tags: [{ Key: 'team', Value: 'one' }] } })
    .mockResolvedValueOnce({ ResourceTagSet: { Tags: [{ Key: 'team', Value: 'two' }] } })
    .mockRejectedValueOnce({ Code: 'InvalidInput', message: 'Invalid ID.', $metadata: { httpStatusCode: 400 } });
  const { result, rerender } = renderHook(({ id }) => useZoneTags(endpoint, id), {
    wrapper,
    initialProps: { id: 'Z1' },
  });

  await waitFor(() => expect(result.current.items).toEqual([{ key: 'team', value: 'one' }]));
  rerender({ id: 'Z2' });
  await waitFor(() => expect(result.current.items).toEqual([{ key: 'team', value: 'two' }]));
  act(() => result.current.refresh());
  await waitFor(() =>
    expect(result.current.failure).toEqual({
      kind: 'other',
      operation: 'ListTagsForResource',
      code: 'InvalidInput',
      message: 'Invalid ID.',
    }),
  );
  expect(result.current.items).toBeUndefined();
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { ResourceType: 'hostedzone', ResourceId: 'Z1' },
    { ResourceType: 'hostedzone', ResourceId: 'Z2' },
    { ResourceType: 'hostedzone', ResourceId: 'Z2' },
  ]);
});
