import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as api from './definition-api';
import type { FamilyStatus } from './definition-api';
import { useFamilyListing, useRevision, useRevisionListing } from './definition-queries';
import { ECS_KEYS } from './queries';

// The hooks over `definition-api.ts`, whose calls the case answers (`definition-api.test.ts` proves the calls).

vi.mock('./definition-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('./definition-api')>();
  return { ...real, listFamilies: vi.fn(), listRevisions: vi.fn(), getRevision: vi.fn() };
});

const ENDPOINT = 'http://127.0.0.1:9997';

let client: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  client.clear();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Whether `key` starts with `root`. */
function under(key: readonly unknown[], root: readonly unknown[]): boolean {
  return root.length <= key.length && root.every((part, index) => key[index] === part);
}

const keys = () =>
  client
    .getQueryCache()
    .getAll()
    .map((query) => query.queryKey);

describe('the keys of the task definition reads', () => {
  it('defaults the family listing to ACTIVE', async () => {
    vi.mocked(api.listFamilies).mockResolvedValue({ items: ['web'] });
    const { result } = renderHook(() => useFamilyListing(ENDPOINT, 'we'), { wrapper });
    await waitFor(() => {
      expect(result.current.items).toEqual(['web']);
    });
    expect(api.listFamilies).toHaveBeenCalledWith(ENDPOINT, 'we', undefined, expect.any(AbortSignal), 'ACTIVE');
  });

  it('pages inactive families by prefix and token, then starts over when the status changes', async () => {
    vi.mocked(api.listFamilies).mockImplementation((_at, _prefix, token) =>
      Promise.resolve(token === undefined ? { items: ['web'], nextToken: 'fam-tok' } : { items: ['worker'] }),
    );
    const initialProps: { status: FamilyStatus } = { status: 'INACTIVE' };
    const listing = renderHook(({ status }: { status: FamilyStatus }) => useFamilyListing(ENDPOINT, 'we', status), {
      initialProps,
      wrapper,
    });
    await waitFor(() => {
      expect(listing.result.current.openEnd).toBe(true);
    });
    act(() => {
      listing.result.current.goToPage(2);
    });
    await waitFor(() => {
      expect(listing.result.current.items).toEqual(['worker']);
    });
    expect(api.listFamilies).toHaveBeenLastCalledWith(ENDPOINT, 'we', 'fam-tok', expect.any(AbortSignal), 'INACTIVE');
    expect(keys().some((key) => under(key, ECS_KEYS.families('INACTIVE', 'we')) && key.includes('fam-tok'))).toBe(true);

    listing.rerender({ status: 'ACTIVE' });
    await waitFor(() => {
      expect(listing.result.current.currentPage).toBe(1);
      expect(listing.result.current.items).toEqual(['web']);
    });
    expect(api.listFamilies).toHaveBeenLastCalledWith(ENDPOINT, 'we', undefined, expect.any(AbortSignal), 'ACTIVE');
  });

  it('keys revisions by family, status and token, and a revision by its own root', async () => {
    vi.mocked(api.listRevisions).mockImplementation((_at, _family, _status, token) =>
      Promise.resolve(
        token === undefined
          ? { items: [{ value: 'web:2', family: 'web', revision: 2 }], nextToken: 'rev-tok' }
          : { items: [] },
      ),
    );
    const revisions = renderHook(() => useRevisionListing(ENDPOINT, 'web', 'INACTIVE'), { wrapper });
    await waitFor(() => {
      expect(revisions.result.current.openEnd).toBe(true);
    });
    act(() => {
      revisions.result.current.goToPage(2);
    });
    await waitFor(() => {
      expect(api.listRevisions).toHaveBeenCalledTimes(2);
    });
    const revisionsKey = keys().find((key) => under(key, ECS_KEYS.familyRevisions('web')) && key.includes('rev-tok'));
    expect(revisionsKey).toBeDefined();
    expect(under(revisionsKey ?? [], ECS_KEYS.familyRevisions('web', 'INACTIVE'))).toBe(true);
    revisions.unmount();

    vi.mocked(api.getRevision).mockResolvedValue({ found: false });
    const revision = renderHook(() => useRevision(ENDPOINT, 'web', 2), { wrapper });
    await waitFor(() => {
      expect(revision.result.current.value).toEqual({ found: false });
    });
    expect(keys().some((key) => under(key, ECS_KEYS.revision('web', 2)))).toBe(true);
    expect(api.getRevision).toHaveBeenCalledWith(ENDPOINT, 'web', 2, expect.any(AbortSignal));
  });
});
