import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { KMS_KEYS, useKmsKey, useRelatedKeyStates, useShownKey } from './queries';

// The query that shows a key and another reader of the same key, each answered when the test says so.

const KEY = 'mrk-1234567890abcdef1234567890abcdef';
const WEST = 'us-west-2';
let nextPort = 9700;

interface Read {
  answer: (description: string) => Promise<void>;
  refuse: () => Promise<void>;
}

const metadata = (description: string) => ({ KeyId: KEY, Description: description });

function controlledReads() {
  const reads: Read[] = [];
  vi.stubGlobal('fetch', (target: RequestInfo | URL, init?: RequestInit) => {
    const request = target instanceof Request ? target : new Request(target, init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Promise.resolve(Response.json({ token: 'test-session' }));
    }
    return new Promise<Response>((resolve) => {
      const reply = (body: unknown, status: number) => act(async () => resolve(Response.json(body, { status })));
      reads.push({
        answer: (description) => reply({ KeyMetadata: metadata(description) }, 200),
        refuse: () => reply({ __type: 'KMSInvalidStateException', message: 'Not now.' }, 400),
      });
    });
  });
  return reads;
}

/** The two queries that show a description, each with what another reader calls as its read starts. */
const SHOWN = [
  {
    query: 'the page',
    useDescription: (endpoint: string) => {
      const { key, failure, observe } = useKmsKey(endpoint, KEY, true, WEST);
      return { description: key?.Description, failure, observe };
    },
    family: KMS_KEYS.detail(KEY, WEST),
  },
  {
    query: 'a related row',
    useDescription: (endpoint: string) => {
      const [state] = useRelatedKeyStates(endpoint, [{ keyId: KEY, region: WEST }], undefined);
      const show = useShownKey();
      const observe = () => show([...KMS_KEYS.related(KEY, WEST), endpoint]);
      return { description: state?.key?.Description, failure: state?.failure, observe };
    },
    family: KMS_KEYS.related(KEY, WEST),
  },
];

afterEach(() => vi.unstubAllGlobals());

describe.each(SHOWN)('the description shown by $query', ({ useDescription, family }) => {
  async function setup() {
    const reads = controlledReads();
    const endpoint = `http://127.0.0.1:${String(nextPort++)}`;
    const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
    const { result } = renderHook(() => useDescription(endpoint), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(reads).toHaveLength(1));
    const signal = new AbortController().signal;
    return {
      reads,
      shown: () => result.current.description,
      failure: () => result.current.failure,
      /** What the query holds now, before a render could show it. */
      held: () => {
        const [query] = client.getQueryCache().findAll({ queryKey: family });
        const { data, status } = query?.state ?? {};
        return { status, description: (data as { Description?: string } | null | undefined)?.Description };
      },
      /** Starts another reader's read. What it returns shows its answer. */
      start: () => {
        const show = result.current.observe();
        return (description: string) => act(() => show(metadata(description), signal));
      },
      /** Starts a read of the query's own. */
      reread: async () => {
        const count = reads.length;
        act(() => void client.invalidateQueries({ queryKey: family }));
        await waitFor(() => expect(reads).toHaveLength(count + 1));
      },
    };
  }

  it('keeps the answer of a later reader when its own earlier read answers last', async () => {
    const { reads, shown, held, start } = await setup();
    const show = start();
    await show('later');
    await waitFor(() => expect(shown()).toBe('later'));
    await reads[0]?.answer('earlier');
    expect(held()).toEqual({ status: 'success', description: 'later' });
  });

  it('keeps its own later answer when an earlier reader answers last', async () => {
    const { reads, shown, held, start, reread } = await setup();
    await reads[0]?.answer('first');
    await waitFor(() => expect(shown()).toBe('first'));
    const show = start();
    await reread();
    await reads[1]?.answer('later');
    await waitFor(() => expect(shown()).toBe('later'));
    await show('earlier');
    expect(held()).toEqual({ status: 'success', description: 'later' });
  });

  it('shows an earlier reader meanwhile and lets its own later read finish', async () => {
    const { reads, shown, start, reread } = await setup();
    await reads[0]?.answer('first');
    await waitFor(() => expect(shown()).toBe('first'));
    const show = start();
    await reread();
    await show('earlier');
    await waitFor(() => expect(shown()).toBe('earlier'));
    await reads[1]?.answer('later');
    await waitFor(() => expect(shown()).toBe('later'));
  });

  it('keeps the later of two readers whichever answers last', async () => {
    const { reads, shown, held, start } = await setup();
    await reads[0]?.answer('first');
    const showEarlier = start();
    const showLater = start();
    await showLater('later');
    await waitFor(() => expect(shown()).toBe('later'));
    await showEarlier('earlier');
    expect(held()).toEqual({ status: 'success', description: 'later' });
  });

  it('hides no later failure of its own behind an earlier answer', async () => {
    const { reads, failure, held, start, reread } = await setup();
    await reads[0]?.answer('first');
    const show = start();
    await reread();
    await reads[1]?.refuse();
    await waitFor(() => expect(failure()).toMatchObject({ code: 'KMSInvalidStateException' }));
    await show('earlier');
    expect(held()).toEqual({ status: 'error', description: 'first' });
  });
});
