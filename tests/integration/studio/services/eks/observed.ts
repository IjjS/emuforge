import { expect, type StudioCode } from '../../support/request-check';
import { sentBodies } from '../../support/sent-bodies';
import type { Ctx } from '../../support/check';

type Fields = Record<string, unknown>;
type Filters = [string, string][];
type Expected = { method: string; path: string; query?: Fields; body?: Fields };

function params(fields: Fields) {
  return Object.entries(fields)
    .flatMap(([key, value]) => (value === undefined ? [] : [value].flat().map((item) => [key, String(item)])))
    .sort();
}

// Describe only the screen inputs. Route members are absent from the JSON body.
function expected(method: string, args: any[]): Expected {
  const [input, second] = args;
  const cluster = '/clusters/' + input;
  const tags = '/tags/' + encodeURIComponent(input);
  const get = (path: string, query?: Fields) => ({ method: 'GET', path, query });
  const post = (path: string, body?: Fields) => ({ method: 'POST', path, body });
  switch (method) {
    case 'createCluster':
      return post('/clusters', input);
    case 'registerCluster':
      return post('/cluster-registrations', input);
    case 'deleteCluster':
      return { method: 'DELETE', path: cluster };
    case 'deregisterCluster':
      return { method: 'DELETE', path: '/cluster-registrations/' + input };
    case 'tagResource':
      return post(tags, { tags: second });
    case 'untagResource':
      return { method: 'DELETE', path: tags, query: { tagKeys: second } };
    case 'associateEncryptionConfig':
      return post(cluster + '/encryption-config/associate', {
        encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: second } }],
      });
    case 'updateClusterConfig':
    case 'updateClusterVersion': {
      const { name, ...patch } = input;
      return post('/clusters/' + name + (method === 'updateClusterConfig' ? '/update-config' : '/updates'), patch);
    }
    case 'startInsightsRefresh':
      return post(cluster + '/insights-refresh');
    case 'cancelUpdate':
      return post(cluster + '/updates/' + second + '/cancel-update');
    case 'describeCluster':
      return get(cluster);
    case 'describeUpdate':
      return get(cluster + '/updates/' + second);
    case 'describeInsight':
      return get(cluster + '/insights/' + second);
    case 'describeInsightsRefresh':
      return get(cluster + '/insights-refresh');
    case 'listTagsForResource':
      return get(tags);
    case 'describeClusterVersions':
      return get('/cluster-versions', {
        nextToken: second,
        ...(input.kind === 'default'
          ? { defaultOnly: true }
          : input.kind === 'selected'
            ? { clusterVersions: [input.version] }
            : {}),
      });
    case 'listOutposts':
      return get('/outposts', { MaxResults: 50, NextToken: input });
    default:
      throw new Error('Missing request expectation for ' + method);
  }
}

export function observe(ctx: Ctx, studio: StudioCode) {
  const bodies = sentBodies(ctx);
  const mark = () => bodies.length;
  function calls(start: number) {
    return bodies
      .slice(start)
      .map((b, i) => ({ ...b, method: studio.requests[start + i].method }))
      .filter((b) => b.path !== '/__emuforge/session');
  }
  function rest(start: number, want: Expected, operation?: string) {
    const records = calls(start);
    expect(records.length).toBe(1);
    const r = records[0];
    const [path, query] = r.path.split('?');
    expect([r.method, path]).toEqual([want.method, want.path]);
    expect([...new URLSearchParams(query)].sort()).toEqual(params(want.query ?? {}));
    const body = r.text ? JSON.parse(r.text) : {};
    // Only these EKS input shapes mark the token as SDK-generated.
    if (
      operation &&
      [
        'createCluster',
        'registerCluster',
        'updateClusterConfig',
        'updateClusterVersion',
        'associateEncryptionConfig',
        'cancelUpdate',
      ].includes(operation)
    )
      delete body.clientRequestToken;
    expect(body).toEqual(want.body ?? {});
  }
  async function request(method: string, args: any[], send: () => Promise<any>) {
    const want = structuredClone(expected(method, args));
    const start = mark();
    try {
      return await send();
    } finally {
      rest(start, want, method);
    }
  }
  async function ec2(action: string, token: string | undefined, filters: Filters, send: () => Promise<any>) {
    const start = mark();
    const result = await send();
    const records = calls(start);
    expect(records.length).toBe(1);
    const r = records[0];
    expect([r.method, r.path]).toEqual(['POST', '/']);
    const query = new URLSearchParams(r.text);
    query.delete('Version');
    const fields: Fields = { Action: action };
    if (action !== 'DescribePlacementGroups') Object.assign(fields, { MaxResults: 50, NextToken: token });
    filters.forEach(([name, value], i) => {
      fields['Filter.' + (i + 1) + '.Name'] = name;
      fields['Filter.' + (i + 1) + '.Value.1'] = value;
    });
    expect([...query].sort()).toEqual(params(fields));
    return result;
  }
  // IAM and KMS can consume intermediate pages internally. Observe only the continuation
  // metadata and KMS identifiers of those choice reads, never a cluster or registration response.
  async function choices(service: 'iam' | 'kms', token: string | undefined, send: () => Promise<any>) {
    const start = mark();
    const before = globalThis.fetch;
    const answers: { marker?: string; ids?: string[] }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await before(input, init);
      if (new URL(response.url).pathname === '/') {
        const copy = response.clone();
        if (service === 'iam') {
          const xml = await copy.text();
          answers.push({ marker: /<Marker>([^<]+)<\/Marker>/.exec(xml)?.[1] });
        } else {
          const page = await copy.json();
          answers.push({ marker: page.NextMarker, ids: page.Keys?.map((key: { KeyId: string }) => key.KeyId) });
        }
      }
      return response;
    }) as typeof fetch;
    try {
      const result = await send();
      const records = calls(start);
      expect(records.length).toBeGreaterThan(0);
      expect(answers.length).toBe(records.length);
      let marker = token,
        alias: string | undefined;
      const ids: string[] = [];
      let listed = false,
        aliases = false;
      for (const [i, r] of records.entries()) {
        expect([r.method, r.path]).toEqual(['POST', '/']);
        if (service === 'iam') {
          const query = new URLSearchParams(r.text);
          query.delete('Version');
          expect([...query].sort()).toEqual(params({ Action: 'ListRoles', MaxItems: 50, Marker: marker }));
          marker = answers[i].marker;
        } else {
          const body = JSON.parse(r.text);
          switch (r.target?.split('.').pop()) {
            case 'ListAliases':
              expect(body).toEqual({ Marker: alias });
              alias = answers[i].marker;
              aliases = true;
              break;
            case 'ListKeys':
              expect(body).toEqual({ Marker: marker });
              marker = answers[i].marker;
              ids.push(...answers[i].ids!);
              listed = true;
              break;
            case 'DescribeKey':
              expect(body).toEqual({ KeyId: ids.shift() });
              break;
            default:
              throw new Error('Unexpected KMS choice operation');
          }
        }
      }
      if (service === 'kms') {
        expect(aliases && listed).toBe(true);
        expect(alias).toBeUndefined();
        expect(ids).toHaveLength(0);
      }
      expect(result.next).toBe(marker);
      return result;
    } finally {
      globalThis.fetch = before;
    }
  }
  return { request, mark, rest, ec2, choices };
}

// Only list/catalogue responses are observed here. Preserve the response for Studio and
// read the continuation from the wire independently of the page its adapter returns.
export async function observedPage(service: 'eks' | 'ec2' | 'outposts', send: () => Promise<any>) {
  const before = globalThis.fetch;
  let received = 0;
  let next: string | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await before(input, init);
    if (new URL(response.url).pathname !== '/__emuforge/session') {
      received++;
      const copy = response.clone();
      if (service === 'ec2') {
        const xml = await copy.text();
        next = /<nextToken>([^<]+)<\/nextToken>/i.exec(xml)?.[1];
      } else {
        const result = await copy.json();
        next = result[service === 'eks' ? 'nextToken' : 'NextToken'] || undefined;
      }
    }
    return response;
  }) as typeof fetch;
  try {
    const page = await send();
    expect(received).toBe(1);
    expect('choices' in page ? page.nextToken : page.next).toBe(next);
    return { items: page.items ?? page.choices, next };
  } finally {
    globalThis.fetch = before;
  }
}
