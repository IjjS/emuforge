import { constants } from 'node:http2';
import { EnvError } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { type Read, shownRead } from './iam';

// A direct setup failure must be an IAM conflict with a reason. Compare Studio with the wire
// values from that request, even when the emulator changes the quota or its wording.
export function refusal(operation: string, answer: Read) {
  if (answer.ok || answer.status !== constants.HTTP_STATUS_CONFLICT || !answer.code || !answer.message) {
    throw new EnvError(`direct ${operation}: expected a quota refusal, got ${shownRead(answer)}`);
  }
  return { operation, code: answer.code, message: answer.message };
}

// SentRequest has no body. Read the Query fields on a copy, leaving the fixture's engine
// restriction and real fetch in place. Only the Studio call is inside this observation.
export async function observeWrites<T>(studio: StudioCode, operation: string, call: () => Promise<T>) {
  const send = globalThis.fetch;
  const writes: URLSearchParams[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === 'POST' && new URL(request.url).origin === studio.endpoint) {
      const fields = new URLSearchParams(await request.clone().text());
      if (fields.get('Action') === operation) writes.push(fields);
    }
    return send(input, init);
  }) as typeof fetch;
  try {
    return { result: await call(), writes };
  } finally {
    globalThis.fetch = send;
  }
}
