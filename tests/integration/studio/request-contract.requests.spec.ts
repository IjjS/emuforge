// Request check of no service (issue 730, test-criteria.md, `studio.request-needs-the-studio-origin`): the contract
// of a request check itself (requirement R1.2). Through the `studio` fixture a request function of Studio's answers,
// every request it sent left with the Studio origin the check's engine was started for, and every one went to that
// engine.

import { expect, test } from './support/request-check';

const LAMBDA_API = 'providers/aws/area/services/lambda/api.ts';

test('studio.request-needs-the-studio-origin', async ({ ctx, studio }) => {
  const api = await studio.load<{
    listFunctions(
      endpoint: string,
      input: { pageSize: number },
      signal: AbortSignal,
    ): Promise<{ functions: unknown[] }>;
  }>(LAMBDA_API);
  const page = await api.listFunctions(studio.endpoint, { pageSize: 10 }, studio.signal);
  expect(Array.isArray(page.functions), 'listFunctions answers a page of functions').toBe(true);

  const studioOrigin = `http://127.0.0.1:${String(ctx.studioPort)}`;
  expect(studio.requests.length, "the requests Studio's code sent").toBeGreaterThan(0);
  for (const request of studio.requests) {
    expect(request.to, `${request.method} ${request.path} went to the check's engine`).toBe(studio.endpoint);
    expect(request.origin, `${request.method} ${request.path} left with the Studio origin`).toBe(studioOrigin);
    expect(request.headers, `${request.method} ${request.path} carries the header`).toContain('origin');
    expect(request.status, `${request.method} ${request.path} was answered`).not.toBeNull();
  }
});
