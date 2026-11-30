import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { deleteStateMachine, listStateMachines, type MachinePage } from './machines-api';
import { useDeleteStateMachine, useStateMachineListing } from './queries';

vi.mock('./machines-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('./machines-api')>();
  return { ...real, listStateMachines: vi.fn(), deleteStateMachine: vi.fn() };
});

const ENDPOINT = 'http://127.0.0.1:8601';
const ARN = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
const PAGE: MachinePage = { items: [{ arn: ARN, name: 'orders' }] };

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(listStateMachines).mockReset();
  vi.mocked(deleteStateMachine).mockReset();
});

describe("the state machines' listing", () => {
  it('is read once the engine address is known, shown loading while the read is out, then its rows', async () => {
    let answer: (page: MachinePage) => void = () => undefined;
    vi.mocked(listStateMachines).mockReturnValueOnce(
      new Promise<MachinePage>((resolve) => {
        answer = resolve;
      }),
    );
    const { result, rerender } = renderHook(({ endpoint }) => useStateMachineListing(endpoint), {
      wrapper,
      initialProps: { endpoint: undefined as string | undefined },
    });
    expect(listStateMachines).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(true);

    rerender({ endpoint: ENDPOINT });
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(1);
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.items).toBeUndefined();
    expect(vi.mocked(listStateMachines).mock.calls[0]?.[0]).toBe(ENDPOINT);
    expect(vi.mocked(listStateMachines).mock.calls[0]?.[1]).toBeUndefined();

    act(() => {
      answer(PAGE);
    });
    await waitFor(() => {
      expect(result.current.items).toEqual(PAGE.items);
    });
    expect(result.current.loading).toBe(false);
  });

  it('shows the failure with the operation name the read refused with', async () => {
    vi.mocked(listStateMachines).mockRejectedValue(
      new RequestError({ kind: 'access-denied', operation: 'ListStateMachines', message: 'denied' }),
    );
    const { result } = renderHook(() => useStateMachineListing(ENDPOINT), { wrapper });
    await waitFor(() => {
      expect(result.current.failure).toEqual({
        kind: 'access-denied',
        operation: 'ListStateMachines',
        message: 'denied',
      });
    });
    expect(result.current.items).toBeUndefined();
  });

  it('is read again from the emulator each time the page is opened', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(PAGE);
    const first = renderHook(() => useStateMachineListing(ENDPOINT), { wrapper });
    await waitFor(() => {
      expect(first.result.current.items).toEqual(PAGE.items);
    });
    first.unmount();

    vi.mocked(listStateMachines).mockResolvedValue({ items: [] });
    const second = renderHook(() => useStateMachineListing(ENDPOINT), { wrapper });
    expect(second.result.current.items).toBeUndefined();
    await waitFor(() => {
      expect(second.result.current.items).toEqual([]);
    });
    expect(listStateMachines).toHaveBeenCalledTimes(2);
  });
});

describe('the delete', () => {
  it('invalidates the service reads on success, so the list reads again', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(PAGE);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () => ({ listing: useStateMachineListing(ENDPOINT), remove: useDeleteStateMachine(ENDPOINT) }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.listing.items).toEqual(PAGE.items);
    });
    const signal = new AbortController().signal;
    await result.current.remove(ARN, undefined, signal);

    expect(deleteStateMachine).toHaveBeenCalledWith(ENDPOINT, ARN, signal);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['aws', 'states'] });
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
  });

  it('cancels a read out before it, so the list reads again, and an earlier answer is not shown', async () => {
    let earlier: (page: MachinePage) => void = () => undefined;
    vi.mocked(listStateMachines)
      .mockReturnValueOnce(
        new Promise<MachinePage>((resolve) => {
          earlier = resolve;
        }),
      )
      .mockResolvedValue({ items: [] });
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    const { result } = renderHook(
      () => ({ listing: useStateMachineListing(ENDPOINT), remove: useDeleteStateMachine(ENDPOINT) }),
      { wrapper },
    );
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(1);
    });

    await result.current.remove(ARN, undefined, new AbortController().signal);
    await waitFor(() => {
      expect(result.current.listing.items).toEqual([]);
    });
    await act(async () => {
      earlier(PAGE);
    });

    expect(listStateMachines).toHaveBeenCalledTimes(2);
    expect(result.current.listing.items).toEqual([]);
  });

  it('a refusal rejects and invalidates nothing', async () => {
    vi.mocked(deleteStateMachine).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DeleteStateMachine' }),
    );
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteStateMachine(ENDPOINT), { wrapper });
    await expect(result.current(ARN, undefined, new AbortController().signal)).rejects.toMatchObject({
      failure: { kind: 'not-implemented', operation: 'DeleteStateMachine' },
    });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
