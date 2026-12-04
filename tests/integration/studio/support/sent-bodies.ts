// The bodies of the requests Studio's code sent in a request check (issue 741): for a line about a value Studio's
// own request holds and no module of Studio exports ("Studio's page size", test-criteria.md of issue 741). The
// `studio` fixture's `requests` hold no body; this reads one beside it and changes nothing of a request or an answer.
//
// `sentBodies(ctx)` is called inside a check, after its `studio` fixture replaced `fetch`: it puts a reader in front
// of that `fetch` until the check ends. Never logged: a body may hold a value the check must not print.

import type { Ctx } from './check';

/** One request of Studio's code: its path, its `X-Amz-Target` (the operation of a JSON protocol) and its body. */
export interface SentBody {
  path: string;
  target: string | null;
  bytes: Buffer;
  /** The body as UTF-8 text. */
  text: string;
}

/** The requests Studio's code sends from now until the check ends, each with its body, in order. */
export function sentBodies(ctx: Ctx): SentBody[] {
  const sent: SentBody[] = [];
  const before = globalThis.fetch;
  const reader = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input.clone() : new Request(input, init);
    const bytes = Buffer.from(await request.arrayBuffer());
    const url = new URL(request.url);
    sent.push({
      path: `${url.pathname}${url.search}`,
      target: request.headers.get('x-amz-target'),
      bytes,
      text: bytes.toString('utf8'),
    });
    return before(input, init);
  }) as typeof fetch;
  globalThis.fetch = reader;
  ctx.own({
    dispose: async () => {
      // The fixture may have put the process's own `fetch` back already; then there is nothing to undo.
      if (globalThis.fetch === reader) globalThis.fetch = before;
    },
  });
  return sent;
}

/**
 * The number the last JSON body sent for `operation` holds under `field`; fails the check when Studio's code sent no
 * such request or the field is no number.
 */
export function sentNumber(sent: readonly SentBody[], operation: string, field: string): number {
  const last = [...sent].reverse().find((request) => request.target?.endsWith(`.${operation}`) === true);
  if (last === undefined) throw new Error(`Studio's code sent no ${operation}`);
  const value = (JSON.parse(last.text) as Record<string, unknown>)[field];
  if (typeof value !== 'number') throw new Error(`Studio's ${operation} holds no number under ${field}`);
  return value;
}

/**
 * The number the last request whose path holds `part` carries in its query string under `name`; fails the check
 * when Studio's code sent no such request or the query holds no number there.
 */
export function sentQueryNumber(sent: readonly SentBody[], part: string, name: string): number {
  const last = [...sent].reverse().find((request) => request.path.split('?')[0]?.includes(part) === true);
  if (last === undefined) throw new Error(`Studio's code sent no request to ${part}`);
  const value = new URLSearchParams(last.path.split('?')[1] ?? '').get(name);
  if (value === null || value.trim() === '' || !Number.isFinite(Number(value))) throw new Error(`Studio's request to ${part} holds no number under ${name}`);
  return Number(value);
}
