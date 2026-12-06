import { GetHostedZoneCommand, ListHostedZonesCommand, Route53Client } from '@aws-sdk/client-route-53';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useHostedZone, useHostedZoneListing } from './queries';

const endpoint = 'http://127.0.0.1:8310';
const zone = { id: 'Z1', name: 'example.test.', private: false, recordCount: 2, comment: undefined };
const hostedZone = { Id: '/hostedzone/Z1', Name: 'example.test.', ResourceRecordSetCount: 2 };
type Command = ListHostedZonesCommand | GetHostedZoneCommand;

function mockSend() {
  return vi
    .spyOn(
      Route53Client.prototype as {
        send: (this: Route53Client, command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    )
    .mockRejectedValue(new Error('Unexpected Route 53 request'));
}

let send: ReturnType<typeof mockSend>;
let client: QueryClient;

beforeEach(() => {
  send = mockSend();
  client = new QueryClient();
});
afterEach(() => {
  client.clear();
  vi.restoreAllMocks();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('uses the reached page tokens when advancing, going back, and refreshing', async () => {
  send.mockResolvedValueOnce({ HostedZones: [hostedZone], IsTruncated: true, NextMarker: 'second' });
  send.mockResolvedValueOnce({ HostedZones: [hostedZone], IsTruncated: true, NextMarker: 'third' });
  send.mockResolvedValueOnce({ HostedZones: [hostedZone] });
  send.mockResolvedValueOnce({
    HostedZones: [{ ...hostedZone, Id: '/hostedzone/Z2' }],
    IsTruncated: true,
    NextMarker: 'third',
  });
  send.mockResolvedValueOnce({
    HostedZones: [{ ...hostedZone, Id: '/hostedzone/Z3' }],
    IsTruncated: true,
    NextMarker: 'third',
  });
  const { result } = renderHook(() => useHostedZoneListing(endpoint), { wrapper });

  await waitFor(() => expect(result.current.items).toEqual([zone]));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.openEnd).toBe(true));
  await waitFor(() => expect(result.current.items).toEqual([zone]));
  act(() => result.current.goToPage(3));
  await waitFor(() => expect(result.current.items).toEqual([zone]));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items?.[0]?.id).toBe('Z2'));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.items?.[0]?.id).toBe('Z3'));

  expect(result.current.currentPage).toBe(2);
  expect(
    send.mock.calls.map(([command]) => {
      expect(command).toBeInstanceOf(ListHostedZonesCommand);
      return command.input;
    }),
  ).toStrictEqual([
    { MaxItems: 100 },
    { MaxItems: 100, Marker: 'second' },
    { MaxItems: 100, Marker: 'third' },
    { MaxItems: 100, Marker: 'second' },
    { MaxItems: 100, Marker: 'second' },
  ]);
});

it('keys zone reads by ID and engine, ignores invalid IDs, and refreshes without keeping failed data', async () => {
  send.mockResolvedValueOnce({ HostedZone: hostedZone });
  send.mockResolvedValueOnce({ HostedZone: { ...hostedZone, Id: '/hostedzone/Z2' } });
  send.mockResolvedValueOnce({ HostedZone: { ...hostedZone, Id: '/hostedzone/Z2' } });
  const { result, rerender } = renderHook(({ endpoint, id }) => useHostedZone(endpoint, id), {
    initialProps: { endpoint, id: 'create' },
    wrapper,
  });

  expect(result.current.loading).toBe(false);
  expect(send).not.toHaveBeenCalled();
  rerender({ endpoint, id: 'Z1' });
  await waitFor(() => expect(result.current.value).toMatchObject({ found: true, zone: { id: 'Z1' } }));
  rerender({ endpoint, id: 'Z2' });
  await waitFor(() => expect(result.current.value).toMatchObject({ found: true, zone: { id: 'Z2' } }));

  const nextEndpoint = 'http://127.0.0.1:8311';
  rerender({ endpoint: nextEndpoint, id: 'Z2' });
  await waitFor(() => expect(result.current.value).toMatchObject({ found: true, zone: { id: 'Z2' } }));
  expect(client.getQueryCache().getAll().at(-1)?.queryKey).toEqual(expect.arrayContaining([nextEndpoint, 'Z2']));
  expect(send).toHaveBeenNthCalledWith(3, expect.any(GetHostedZoneCommand), { abortSignal: expect.any(AbortSignal) });
  await expect(send.mock.contexts[2]?.config.endpoint?.()).resolves.toMatchObject({
    protocol: 'http:',
    hostname: '127.0.0.1',
    port: 8311,
  });

  const failure = { kind: 'other', operation: 'GetHostedZone', code: 'InvalidInput' } as const;
  send.mockRejectedValueOnce({ name: 'InvalidInput', $fault: 'client', $metadata: { httpStatusCode: 400 } });
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.failure).toStrictEqual(failure));
  expect(result.current.value).toBeUndefined();
  expect(send).toHaveBeenNthCalledWith(4, expect.any(GetHostedZoneCommand), { abortSignal: expect.any(AbortSignal) });
  expect(send.mock.contexts[3]).toBe(send.mock.contexts[2]);
  expect(
    send.mock.calls.map(([command]) => {
      expect(command).toBeInstanceOf(GetHostedZoneCommand);
      return command.input;
    }),
  ).toStrictEqual([{ Id: 'Z1' }, { Id: 'Z2' }, { Id: 'Z2' }, { Id: 'Z2' }]);
});
