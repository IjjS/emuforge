import {
  ECRServiceException,
  type CreateRepositoryCreationTemplateCommandInput as Create,
  type UpdateRepositoryCreationTemplateCommandInput as Update,
  type RepositoryCreationTemplate,
} from '@aws-sdk/client-ecr';
import { expect, type StudioCode } from '../../support/request-check';

type Call<I, O> = (endpoint: string, input: I, signal: AbortSignal) => Promise<O>;
const area = 'providers/aws/area/';
export function api(studio: StudioCode) {
  return studio.load<{
    listTemplates: Call<string | undefined, unknown>;
    readTemplate: Call<string, unknown>;
    createTemplate: Call<Create, RepositoryCreationTemplate>;
    updateTemplate: Call<Update, unknown>;
    deleteTemplate: Call<string, unknown>;
  }>(area + 'services/ecr/template-api.ts');
}

type Key = { id: string; arn: string; aliases: string[] };
type Page = { items: Key[]; next?: string; readNext?: (signal: AbortSignal) => Promise<Page> };
export async function choices(studio: StudioCode) {
  const { kmsKeyChoices } = await studio.load<{
    kmsKeyChoices: (
      endpoint: string,
      filter: { spec: string },
    ) => {
      read: (endpoint: string, text: string, token: undefined, signal: AbortSignal) => Promise<Page>;
      optionOf: (key: Key) => { label: string; value: string };
    };
  }>(area + 'components/kms-key-choices.ts');
  const source = kmsKeyChoices(studio.endpoint, { spec: 'SYMMETRIC_DEFAULT' });
  let page = await source.read(studio.endpoint, '', undefined, studio.signal);
  const items = [...page.items];
  const seen = new Set<string>();
  while (page.next) {
    expect(seen.has(page.next)).toBe(false);
    seen.add(page.next);
    page = await page.readNext!(studio.signal);
    items.push(...page.items);
  }
  return { items, optionOf: source.optionOf };
}

export async function refusal(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    if (!(error instanceof ECRServiceException)) throw error;
    return { code: error.name, message: error.message };
  }
  throw new Error('Direct operation unexpectedly succeeded');
}

// Observe just the ECR JSON payload. Forward the original request through the fixture's loopback guard.
export async function sent<T>(expected: object, call: () => Promise<T>) {
  const forward = globalThis.fetch;
  const bodies: unknown[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request && input.headers.has('x-amz-target')) bodies.push(await input.clone().json());
    return forward(input, init);
  }) as typeof fetch;
  try {
    const result = await call();
    expect(bodies).toStrictEqual([expected]);
    return result;
  } finally {
    globalThis.fetch = forward;
  }
}
