// Observe EC2 Query fields whose omission gives the same stored value. Leave the fixture's
// engine-only fetch, session handling, request and response intact.
export async function queryFields<T>(action: string, fields: string[], send: () => Promise<T>) {
  const forward = globalThis.fetch;
  const observed: Record<string, string[]>[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request && input.method === 'POST') {
      const body = new URLSearchParams(await input.clone().text());
      if (body.get('Action') === action)
        observed.push(Object.fromEntries(fields.map((key) => [key, body.getAll(key)])));
    }
    return forward(input, init);
  }) as typeof fetch;
  try {
    const result = await send();
    return { result, observed };
  } finally {
    globalThis.fetch = forward;
  }
}
