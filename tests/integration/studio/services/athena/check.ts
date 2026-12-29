import { expect, type StudioCode } from '../../support/request-check';
import type { Ctx } from '../../support/check';
import { sentBodies } from '../../support/sent-bodies';
import { world, rejected, type Data } from './direct';

export type Check = ReturnType<typeof check>;
export function check(ctx: Ctx, studio: StudioCode, port: number) {
  const sent = sentBodies(ctx);
  const load = (file: string) => studio.load<Data>('providers/aws/area/' + file + '.ts');
  const api = (file: string) => load('services/athena/' + file);
  function bodies(operation: string) {
    return sent.filter((x) => x.target?.endsWith('.' + operation)).map((x) => JSON.parse(x.text));
  }
  function wire(operation: string, input: Data, token = false) {
    const body = bodies(operation).at(-1);
    expect(body).toStrictEqual(token ? { ...input, ClientRequestToken: expect.any(String) } : input);
  }
  return { ...world(ctx, port), load, api, bodies, wire, e: studio.endpoint, s: studio.signal };
}
export async function refusal(direct: Promise<unknown>, studio: () => Promise<unknown>) {
  const raw = await rejected(direct);
  expect(raw.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  const { failure } = await rejected(studio());
  expect(failure).toMatchObject({ kind: 'other', code: raw.name, message: raw.message });
  return failure;
}
// Each side follows its own opaque tokens. A cycle is a failure even if both sides repeat.
export async function pages(
  read: (token?: string) => Promise<Data>,
  direct: (token?: string) => Promise<Data>,
  compare = (actual: any[], expected: any[]) => expect(actual).toEqual(expected),
) {
  const all: any[] = [],
    seen = new Set<string>();
  let token: string | undefined, other: string | undefined;
  do {
    const page = await read(token),
      raw = await direct(other);
    compare(page.items, raw.items ?? []);
    all.push(...page.items);
    token = page.next;
    other = raw.next || undefined;
    expect(Boolean(token)).toBe(Boolean(other));
    if (token) {
      expect(seen.has(token)).toBe(false);
      seen.add(token);
    }
  } while (token);
  return all;
}
export function listing(client: Data, operation: string, key: string, input: Data = {}, limit = 1) {
  return async (NextToken?: string) => {
    const result = await client[operation]({ ...input, MaxResults: limit, NextToken });
    return { items: result[key], next: result.NextToken };
  };
}
export async function batch(w: Check, ids: string[], named = false, partial = false) {
  const { a, api, e, s } = w;
  const read = await api(named ? 'named/requests' : 'executions/requests');
  const got = named ? await read.batchGetNamedQuery(e, ids, s) : await read.batchGetQueryExecution(e, ids, s);
  const raw: Data = named
    ? await a.batchGetNamedQuery({ NamedQueryIds: ids })
    : await a.batchGetQueryExecution({ QueryExecutionIds: ids });
  expect(got.filter((row: Data) => row.refusal)).toHaveLength(partial ? 1 : 0);
  if (partial) expect(got.filter((row: Data) => row.value)).toHaveLength(1);
  const field = named ? 'NamedQueryId' : 'QueryExecutionId';
  expect(got).toEqual(
    ids.map((id) => {
      const row = (raw[named ? 'NamedQueries' : 'QueryExecutions'] ?? []).find((x: Data) => x[field] === id);
      if (!row) {
        const failure = raw['Unprocessed' + field + 's'].find((x: Data) => x[field] === id);
        return { id, refusal: { code: failure.ErrorCode, message: failure.ErrorMessage } };
      }
      return {
        id,
        value: named
          ? summary(row)
          : {
              id,
              workGroup: row.WorkGroup,
              state: row.Status?.State,
              submittedAt: row.Status?.SubmissionDateTime,
              durationMillis: row.Statistics?.TotalExecutionTimeInMillis,
              scannedBytes: row.Statistics?.DataScannedInBytes,
            },
      };
    }),
  );
}
export function summary(row: Data) {
  return {
    id: row.NamedQueryId,
    name: row.Name,
    database: row.Database,
    description: row.Description,
    workGroup: row.WorkGroup,
  };
}
