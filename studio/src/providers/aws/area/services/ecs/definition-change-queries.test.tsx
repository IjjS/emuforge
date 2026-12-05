import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import * as api from './definition-change-api';
import { useDeleteRevisions, useDeregisterRevisions } from './definition-change-queries';
import { DEFINITION_CHOICE_KEYS } from './definition-choices';
import { ECS_KEYS } from './queries';

vi.mock('./definition-change-api', () => ({ deleteRevisions: vi.fn(), deregisterRevision: vi.fn() }));

const ENDPOINT = 'http://127.0.0.1:9997';
const DEREGISTER_REFUSAL = new RequestError({
  kind: 'other',
  operation: 'DeregisterTaskDefinition',
  code: 'ClientException',
  message: 'Unable to describe task definition.',
});
const DELETE_REFUSAL = new RequestError({
  kind: 'other',
  operation: 'DeleteTaskDefinitions',
  code: 'ClientException',
});

let client: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  client.clear();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function expectedKeys(family: string, revisions: number[]) {
  return [
    ECS_KEYS.families(),
    ECS_KEYS.familyRevisions(family),
    ...revisions.map((revision) => ECS_KEYS.revision(family, revision)),
    DEFINITION_CHOICE_KEYS.families,
    DEFINITION_CHOICE_KEYS.revisions,
  ];
}

describe('useDeregisterRevisions', () => {
  it('waits for each answer before sending the next deregister in order', async () => {
    let answerFirst = () => {};
    vi.mocked(api.deregisterRevision)
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            answerFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useDeregisterRevisions(ENDPOINT), { wrapper });
    const { signal } = new AbortController();
    const outcome = result.current(['web:3', 'web:2'], signal);
    expect(api.deregisterRevision).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'web', 3, signal);

    answerFirst();
    await expect(outcome).resolves.toEqual({ deregistered: ['web:3', 'web:2'], failures: [] });
    expect(api.deregisterRevision).toHaveBeenNthCalledWith(2, ENDPOINT, 'web', 2, signal);
  });

  it('continues after a refusal and reports both outcomes', async () => {
    vi.mocked(api.deregisterRevision).mockRejectedValueOnce(DEREGISTER_REFUSAL).mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useDeregisterRevisions(ENDPOINT), { wrapper });
    const { signal } = new AbortController();

    await expect(result.current(['web:3', 'web:2'], signal)).resolves.toEqual({
      deregistered: ['web:2'],
      failures: [{ value: 'web:3', failure: DEREGISTER_REFUSAL.failure }],
    });
    expect(api.deregisterRevision).toHaveBeenNthCalledWith(2, ENDPOINT, 'web', 2, signal);
  });

  it('sends no further deregisters if the signal aborts after the first answer', async () => {
    const controller = new AbortController();
    vi.mocked(api.deregisterRevision).mockImplementationOnce(async () => {
      queueMicrotask(() => {
        controller.abort();
      });
    });
    const { result } = renderHook(() => useDeregisterRevisions(ENDPOINT), { wrapper });

    await expect(result.current(['web:3', 'web:2'], controller.signal)).resolves.toEqual({
      deregistered: ['web:3'],
      failures: [],
    });
    expect(api.deregisterRevision).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'web', 3, controller.signal);
  });

  it('invalidates the families, the affected family and revisions, and the definition choices', async () => {
    vi.mocked(api.deregisterRevision).mockResolvedValue(undefined);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeregisterRevisions(ENDPOINT), { wrapper });

    await result.current(['web:3', 'web:2'], new AbortController().signal);

    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toHaveLength(6);
    expect(keys).toEqual(expect.arrayContaining(expectedKeys('web', [3, 2])));
  });

  it('does not invalidate anything when all deregisters are refused', async () => {
    vi.mocked(api.deregisterRevision).mockRejectedValue(DEREGISTER_REFUSAL);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeregisterRevisions(ENDPOINT), { wrapper });

    await result.current(['web:3', 'web:2'], new AbortController().signal);

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('returns the complete outcome when an invalidated read answers before the caller receives it', async () => {
    vi.mocked(api.deregisterRevision).mockResolvedValueOnce(undefined).mockRejectedValueOnce(DEREGISTER_REFUSAL);
    const read = vi.fn().mockReturnValueOnce('ACTIVE').mockReturnValueOnce('INACTIVE');
    const query = renderHook(() => useQuery({ queryKey: ECS_KEYS.revision('web', 3), queryFn: read }), { wrapper });
    await waitFor(() => {
      expect(query.result.current.data).toBe('ACTIVE');
    });
    const { result } = renderHook(() => useDeregisterRevisions(ENDPOINT), { wrapper });

    const outcome = await result.current(['web:3', 'web:2'], new AbortController().signal);

    expect(read).toHaveReturnedTimes(2);
    expect(read).toHaveLastReturnedWith('INACTIVE');
    expect(outcome).toEqual({
      deregistered: ['web:3'],
      failures: [{ value: 'web:2', failure: DEREGISTER_REFUSAL.failure }],
    });
  });
});

describe('useDeleteRevisions', () => {
  it('returns the API outcome and invalidates only the deleted revision and the list roots', async () => {
    const outcome = { deleted: ['team/api:web:2'], failures: [{ value: 'web:3', reason: 'Still active.' }] };
    vi.mocked(api.deleteRevisions).mockResolvedValue(outcome);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteRevisions(ENDPOINT), { wrapper });
    const values = ['team/api:web:2', 'web:3'];
    const { signal } = new AbortController();

    await expect(result.current(values, signal)).resolves.toBe(outcome);
    expect(api.deleteRevisions).toHaveBeenCalledExactlyOnceWith(ENDPOINT, values, signal);
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toHaveLength(5);
    expect(keys).toEqual(expect.arrayContaining(expectedKeys('team/api:web', [2])));
  });

  it('returns per-entry failures and invalidates nothing when nothing is deleted', async () => {
    const outcome = { deleted: [], failures: [{ value: 'web:3', reason: 'Still active.' }] };
    vi.mocked(api.deleteRevisions).mockResolvedValue(outcome);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteRevisions(ENDPOINT), { wrapper });

    await expect(result.current(['web:3'], new AbortController().signal)).resolves.toBe(outcome);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('throws a request refusal without invalidating anything', async () => {
    vi.mocked(api.deleteRevisions).mockRejectedValue(DELETE_REFUSAL);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteRevisions(ENDPOINT), { wrapper });

    await expect(result.current(['web:3'], new AbortController().signal)).rejects.toBe(DELETE_REFUSAL);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
