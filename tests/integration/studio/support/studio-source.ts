// Studio's own source, run outside a browser by a request check (issue 730, `request-check.ts`).
//
// `loadStudio` loads a module of the checkout's `studio/src` as it is on disk, with a dynamic `import()` of its
// absolute path: a request check calls the request functions the screens call, never a copy of a request.
//
// `asBrowser` replaces the process's `fetch`, for one check, by one that adds what a browser adds by itself and
// nothing else: `Origin` of the Studio origin the check's engine admits, and the `Sec-Fetch-*` headers of a request
// a page of that origin makes to the engine. It records each request (never a header's value but the `user-agent`
// and a 401's challenge scheme: the session token is a header) and keeps the destination rule of the browser checks' proxy for a process that
// has none: an address that is not the check's engine is refused before anything is sent, recorded with no status,
// and the call rejects, so the check fails on it: such a request is a fault of Studio's code, not of the
// environment. It changes nothing else of a request and nothing of an answer.

import fs from 'node:fs';
import path from 'node:path';

import type { Ctx } from './check';

/** One request Studio's code sent through `fetch` in a request check. */
export interface SentRequest {
  method: string;
  /** Scheme, host and port the request went to. */
  to: string;
  /** Path and query. */
  path: string;
  /** The names of its headers, lower case, as they left. */
  headers: string[];
  /** The `Origin` it left with, read from the request: the one a browser would have added; `null` when refused. */
  origin: string | null;
  userAgent: string | null;
  /** The status of the answer; `null` when no answer came. */
  status: number | null;
  /**
   * For an answer 401 with a `WWW-Authenticate` header, the scheme of its first challenge (the header's first token);
   * `null` otherwise. Only the scheme: no parameter, no other header value.
   */
  challenge: string | null;
}

/** The scheme of the first challenge of a 401's `WWW-Authenticate`, or `null`. */
export function challengeOf(response: Response): string | null {
  if (response.status !== 401) return null;
  const scheme = /^\s*([^\s,]+)/.exec(response.headers.get('www-authenticate') ?? '')?.[1];
  return scheme ?? null;
}

/** The module at `studio/src/<relative>` of the checkout. */
export async function loadStudio<T = Record<string, unknown>>(
  ctx: Pick<Ctx, 'studioDir'>,
  relative: string,
): Promise<T> {
  const file = path.join(ctx.studioDir, 'src', relative);
  if (!fs.existsSync(file)) throw new Error(`Studio source missing at ${file}`);
  return (await import(file)) as T;
}

/**
 * Replaces `fetch` until the returned function is called. `engine` is the one address requests may go to;
 * `studioOrigin` the origin the engine was started for.
 */
export function asBrowser(ctx: Ctx, engine: string, studioOrigin: string, sent: SentRequest[]): () => void {
  const runtimeFetch = globalThis.fetch;
  const allowed = new URL(engine).origin;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== allowed) {
      ctx.log(`refused request of Studio's code to ${url.origin}: a request check reaches only its engine`);
      sent.push({
        method: request.method,
        to: url.origin,
        path: `${url.pathname}${url.search}`,
        headers: [...request.headers.keys()].map((name) => name.toLowerCase()),
        origin: request.headers.get('origin'),
        userAgent: request.headers.get('user-agent'),
        status: null,
        challenge: null,
      });
      throw new Error(`Studio's code sent a request to ${url.origin}, not to the check's engine ${allowed}`);
    }
    request.headers.set('Origin', studioOrigin);
    request.headers.set('Sec-Fetch-Site', 'same-site');
    request.headers.set('Sec-Fetch-Mode', 'cors');
    request.headers.set('Sec-Fetch-Dest', 'empty');
    const record: SentRequest = {
      method: request.method,
      to: url.origin,
      path: `${url.pathname}${url.search}`,
      headers: [...request.headers.keys()].map((name) => name.toLowerCase()),
      origin: request.headers.get('origin'),
      userAgent: request.headers.get('user-agent'),
      status: null,
      challenge: null,
    };
    sent.push(record);
    const response = await runtimeFetch(request);
    record.status = response.status;
    record.challenge = challengeOf(response);
    // A challenged answer names its scheme, so the line tells the engine's session gate from any other 401.
    const challenge = record.challenge === null ? '' : ` ${record.challenge}`;
    ctx.log(`studio request: ${record.method} ${url.pathname} -> ${String(response.status)}${challenge}`);
    return response;
  }) as typeof fetch;
  return () => {
    globalThis.fetch = runtimeFetch;
  };
}
