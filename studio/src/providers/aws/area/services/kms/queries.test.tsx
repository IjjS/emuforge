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
    return {
      reads,
      client,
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
        const { signal } = new AbortController();
        return (description: string) => act(() => show(metadata(description), signal));
      },
      /** The same for a reader whose answer is still waiting for the query's own read to be cancelled as `meanwhile` runs. */
      startInterrupted: () => {
        const show = result.current.observe();
        const reader = new AbortController();
        return (description: string, meanwhile: (reader: AbortController) => unknown) =>
          act(async () => {
            const showing = show(metadata(description), reader.signal);
            await meanwhile(reader);
            await showing;
          });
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

  it('shows nothing of a reader that is left while the first read is cancelled for it, and reads again', async () => {
    const { reads, shown, held, start, startInterrupted } = await setup();
    const showEarlier = start();
    const showLeft = startInterrupted();
    await showLeft('left', (reader) => reader.abort());
    expect(held()).toEqual({ status: 'pending', description: undefined });
    expect(shown()).toBeUndefined();
    await waitFor(() => expect(reads).toHaveLength(2));

    // The reader that was left has no place in the order: one that started before it is still shown.
    await showEarlier('earlier');
    expect(held()).toEqual({ status: 'success', description: 'earlier' });
    await reads[1]?.answer('own');
    await waitFor(() => expect(shown()).toBe('own'));
  });

  it('keeps what it shows when a reader is left while a read again is cancelled for it', async () => {
    const { reads, shown, held, startInterrupted, reread } = await setup();
    await reads[0]?.answer('first');
    await waitFor(() => expect(shown()).toBe('first'));
    await reread();
    const showLeft = startInterrupted();
    await showLeft('left', (reader) => reader.abort());
    expect(held()).toEqual({ status: 'success', description: 'first' });
    expect(shown()).toBe('first');
    await waitFor(() => expect(reads).toHaveLength(3));
    await reads[2]?.answer('again');
    await waitFor(() => expect(shown()).toBe('again'));
  });

  it.each([
    { cancelled: 'the first read', count: 1 },
    { cancelled: 'a read again', count: 2 },
  ])('keeps a live reader that answers while $cancelled is cancelled for one that is left', async ({ count }) => {
    const { reads, client, shown, failure, held, start, startInterrupted, reread } = await setup();
    if (count === 2) {
      await reads[0]?.answer('first');
      await waitFor(() => expect(shown()).toBe('first'));
      await reread();
    }
    const showLeft = startInterrupted();
    const showLive = start();
    await showLeft('left', (reader) => {
      reader.abort();
      return showLive('live');
    });
    expect(held()).toEqual({ status: 'success', description: 'live' });
    await waitFor(() => expect(shown()).toBe('live'));
    // The cancelled read has its replacement: none is under way, and none was sent.
    expect(client.isFetching({ queryKey: family })).toBe(0);
    expect(reads).toHaveLength(count);
    expect(failure()).toBeUndefined();
  });

  it('gives its answer to no other query once its own was removed while its read was cancelled', async () => {
    const { client, startInterrupted } = await setup();
    const cache = client.getQueryCache();
    const [query] = cache.findAll({ queryKey: family });
    const queryKey = query?.queryKey ?? [];
    const showRemoved = startInterrupted();
    await showRemoved('late', () => client.removeQueries({ queryKey, exact: true }));
    expect(cache.find({ queryKey, exact: true })?.state.data).toBeUndefined();
  });

  it('leaves a query that took the place of its own alone', async () => {
    const { client, startInterrupted } = await setup();
    const [query] = client.getQueryCache().findAll({ queryKey: family });
    const queryKey = query?.queryKey ?? [];
    const showReplaced = startInterrupted();
    await showReplaced('late', () => {
      client.removeQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, metadata('replacement'));
    });
    expect(client.getQueryData(queryKey)).toEqual(metadata('replacement'));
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
